import "server-only";

import { MongoError, MongoServerError } from "mongodb";

import { signInStore } from "./db";
import { logger } from "./logging";

import type { IndexOptions, IndexSpecification, ServerHeartbeatSucceededEvent } from "mongodb";

// Named for what the database holds rather than for the library that writes it, so the next swap
// inherits a name it does not have to migrate.
export const MONGO_DB_NAME = "auth";

/** One index of the sign-in store, as `createIndex` takes it. */
type AuthIndex = {
  readonly collection: "session" | "passkey" | "user" | "verification";
  readonly key: IndexSpecification;
  readonly options: IndexOptions & { readonly name: string };
};

/**
 * The sign-in store's indexes the library's adapter leaves to this application. The adapter builds one for each field
 * its schema marks, the plain ones on the session's and the passkey's `userId` and the code row's `identifier` among
 * them, and it reports a build failed at its start on the console, outside the envelope. It builds no expiry and no
 * unique credential. A unique index is the one guard against two writes racing for a key, so each stands here, the two
 * the adapter builds under the same name and options included: this build logs a failure as an event of its own and,
 * after an outage, asks again once the store answers. The adapter's plain index on the passkey's `credentialID`,
 * beside the unique one here, comes back at every boot.
 */
export const AUTH_INDEXES: readonly AuthIndex[] = [
  // The cookie's own value, read by every guard.
  { collection: "session", key: { token: 1 }, options: { name: "session_token_uidx", unique: true } },
  // Each of these three names is the one production's hand-made index carries, which can change there
  // without us: a same-key index under another name refuses the build with code 85.
  { collection: "session", key: { expiresAt: 1 }, options: { name: "expiresAt_1", expireAfterSeconds: 0 } },
  { collection: "passkey", key: { credentialID: 1 }, options: { name: "credentialID_1", unique: true } },
  { collection: "verification", key: { expiresAt: 1 }, options: { name: "expiresAt_1", expireAfterSeconds: 0 } },
  // Unique, or a ban ending the sessions of one account at an address leaves a second one's standing.
  { collection: "user", key: { email: 1 }, options: { name: "user_email_uidx", unique: true } },
];

/** The run in flight, which the next waits out, so no two runs build at once. */
let running: Promise<void> = Promise.resolve();

/** Whether a rebuild already waits on the store's recovery, so one outage arms one. */
let rebuildArmed = false;

/**
 * Every build one after another, after any run in flight, since a build past the server's three at once, the adapter's
 * own counted, waits inside the client's socket bound.
 */
export function buildAuthIndexes(): Promise<void> {
  running = running.then(buildOnce);
  return running;
}

async function buildOnce(): Promise<void> {
  const database = signInStore().db(MONGO_DB_NAME);

  for (const { collection, key, options } of AUTH_INDEXES) {
    // Every failure is caught, since the boot calls this unawaited and a rejection would go unhandled.
    try {
      // Under the client's socket bound like every call: a build outlasting it is logged unbuilt and asked for again on
      // the next writable heartbeat.
      await database.collection(collection).createIndex(key, options, undefined);
    } catch (failed) {
      logUnbuilt(options.name, failed);
      // No server code is a store that did not answer, or answered slower than the client waits, which judged no index;
      // a server code is the store's verdict, which asking again only repeats.
      if (!(failed instanceof MongoServerError)) rebuildOnRecovery();
    }
  }
}

/**
 * The build run again on the next heartbeat a writable server answers rather than at the next boot, since a store that
 * stayed writable but timed out never changes its topology, as the driver marks no server unknown for such a timeout.
 */
function rebuildOnRecovery(): void {
  if (rebuildArmed) return;
  rebuildArmed = true;
  const store = signInStore();
  const recovered = ({ reply }: ServerHeartbeatSucceededEvent): void => {
    if (reply["isWritablePrimary"] !== true) return;
    store.off("serverHeartbeatSucceeded", recovered);
    rebuildArmed = false;
    void buildAuthIndexes();
  };
  store.on("serverHeartbeatSucceeded", recovered);
}

/**
 * The index and the server's code, never the message, which quotes a duplicate's value, an address on `user.email`; the
 * deploy finds an unbuilt index by this event's name, so a rename reads there as every index built.
 */
function logUnbuilt(index: string, failed: unknown): void {
  logger.error("auth.index_unbuilt", undefined, {
    index,
    name: failed instanceof Error ? failed.name : "unknown",
    code: failed instanceof MongoError ? failed.code : undefined,
    codeName: failed instanceof MongoError ? Reflect.get(failed, "codeName") : undefined,
  });
}
