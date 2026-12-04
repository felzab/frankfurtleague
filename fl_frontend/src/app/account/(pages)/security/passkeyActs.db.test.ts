import { randomUUID } from "node:crypto";

import { assert, beforeEach, describe, expect, it } from "vitest";

import { ADMIN_EMAIL, configDouble, cookieHeader, ORIGIN, overriding, registerAuthDoubles, signInByCode } from "@/test-support/authDoubles";
import { emptyStore } from "@/test-support/emptyStore";
import { cacheCalls, NEXT_CACHE_DOUBLE } from "@/test-support/nextRequest";
import { replicaSetUrl, startReplicaSet } from "@/test-support/replicaSet";
import { signInIndexesForTheFile } from "@/test-support/signInIndexes";
import { captureLog } from "@/test-support/stdoutCapture";

import type { MongoClient } from "mongodb";

// A replica set: the property under test is a transaction's.
const { mongod, closing } = await startReplicaSet();

// The set advertises its container-internal address, which topology discovery would follow and find nothing.
const MONGO_URL = replicaSetUrl(mongod);

// The real `fl_frontend/src/core/db.ts`, which the auth doubles replace by default: the client
// under test is the one it builds.
const PRODUCTION_DB = "@/core/db";

type Method = (...args: unknown[]) => unknown;

const bound = (target: object, value: unknown): unknown => (typeof value === "function" ? (value as Method).bind(target) : value);

/** The client `fl_frontend/src/core/db.ts` built, which the double below stands over. */
let productionClient: unknown;

/** What the request a case arrives as carries. */
let requestHeaders: Headers | undefined;

const wrapCollection = (name: string, collection: object): object =>
  new Proxy(collection, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target);
      if (name === "session" && prop === "deleteMany") {
        return async (...args: unknown[]) => {
          await signingOut();
          return (value as Method).apply(target, args);
        };
      }
      return bound(target, value);
    },
  });

const wrapDb = (db: object): object =>
  new Proxy(db, {
    get(target, prop) {
      const value: unknown = Reflect.get(target, prop, target);
      if (prop === "collection")
        return (name: string, options?: unknown) => wrapCollection(name, (value as Method).call(target, name, options) as object);
      return bound(target, value);
    },
  });

/* The real client, whose session `deleteMany` runs `signingOut` first, inside the removal's transaction. */
const DB_DOUBLE = overriding(PRODUCTION_DB, {
  signInStore: (db) => {
    productionClient = (db.signInStore as () => object)();
    const wrapped = new Proxy(productionClient as object, {
      get(target, prop) {
        const value: unknown = Reflect.get(target, prop, target);
        if (prop === "db") return (name: string, options?: unknown) => wrapDb((value as Method).call(target, name, options) as object);
        return bound(target, value);
      },
    });
    return () => wrapped;
  },
});

const HEADERS_DOUBLE = { headers: () => Promise.resolve(requestHeaders) };

registerAuthDoubles({
  core: { config: configDouble({}, { mongodbUri: () => MONGO_URL }), db: DB_DOUBLE },
  specifiers: {
    "next/headers": HEADERS_DOUBLE,
    "next/cache": NEXT_CACHE_DOUBLE,
  },
});

/** Every line the real logger writes, read off standard output. */
const log = captureLog();

/** The events of the lines written at warning level since the case began. */
const warnings = (): string[] => log.lines().flatMap((line) => (line.level === "WARNING" ? [line.message] : []));

/** What runs as a removal reaches its sign-out: inside its transaction, after its delete. */
let signingOut: () => Promise<unknown> = async () => undefined;

// Imported here rather than at the top: `vi.doMock` reaches only the modules imported after it.
const { auth } = await import("@/core/auth/library");
const authIndexes = await import("@/core/authIndexes");
const { MONGO_DB_NAME } = authIndexes;
const { removePasskeyAction } = await import("./passkeyActs");

const realClient = productionClient as MongoClient;
closing(() => realClient.close());
const authDb = () => realClient.db(MONGO_DB_NAME);

signInIndexesForTheFile(authIndexes, mongod);

beforeEach(async () => {
  signingOut = async () => undefined;
  await emptyStore(authDb());
});

/** The passkey the acting device signed in with, which `seedPasskeys` writes last unless a case names it. */
const OWN_CREDENTIAL = "fl-passkey-db-own";

/**
 * The administrator the account page acts as, signed in just now by the passkey `credentialID` names:
 * the stamp its assertion writes, set on the session this call minted and on no earlier one.
 */
async function steppedUpAdmin(credentialID = OWN_CREDENTIAL): Promise<{ cookie: string; userId: string }> {
  const cookie = cookieHeader(await signInByCode(auth, ADMIN_EMAIL));

  await authDb()
    .collection("session")
    .updateMany(
      { passkeyCredentialId: { $exists: false } },
      { $set: { authFactor: "passkey", passkeyCredentialId: credentialID, createdAt: new Date() } },
    );

  const [user] = await authDb().collection("user").find({}).toArray();
  assert.ok(user, "the verification wrote no user row");
  return { cookie, userId: String(user._id) };
}

/**
 * Rows in the shape the plugin's own writes give them; `credentialIDs` names the first ones. The last
 * is the acting device's own passkey, which every guard asks for.
 */
async function seedPasskeys(userId: string, count: number, credentialIDs: readonly string[] = []): Promise<string[]> {
  const { adapter } = await auth.$context;
  const ids: string[] = [];
  for (let index = 0; index < count; index += 1) {
    const row = await adapter.create<Record<string, unknown>, { id: string }>({
      model: "passkey",
      data: {
        userId,
        credentialID: credentialIDs[index] ?? (index === count - 1 ? OWN_CREDENTIAL : `fl-passkey-db-${randomUUID()}`),
        publicKey: "fabricated-public-key",
        counter: 0,
        deviceType: "singleDevice",
        backedUp: false,
        transports: "internal",
        createdAt: new Date(),
      },
    });
    ids.push(row.id);
  }
  return ids;
}

async function passkeyRows(): Promise<Record<string, unknown>[]> {
  return authDb().collection("passkey").find({}).toArray();
}

const { COPY } = await import("@/core/copy/shared");

/** A removal the store failed under, whatever became of it. */
const UNEXPECTED = { ok: false, reason: COPY.shared.failure.unexpected };

describe("two removals by one administrator in turn, against a real database", () => {
  // The count inside the removal's transaction keeps an administrator's last passkey, their only way into the administration.
  it("removes the first of two passkeys and refuses the second as the last", async () => {
    const { cookie, userId } = await steppedUpAdmin();
    const [first, last] = await seedPasskeys(userId, 2);
    assert.ok(first && last);
    requestHeaders = new Headers({ ...ORIGIN, cookie });

    const answers = [
      await removePasskeyAction({ id: first, holder: ADMIN_EMAIL }),
      await removePasskeyAction({ id: last, holder: ADMIN_EMAIL }),
    ];

    // The page read again shows the last passkey's removal locked.
    expect({ answers, rows: (await passkeyRows()).length }).toStrictEqual({
      answers: [
        { ok: true, value: "otherDevices" },
        { ok: false, reason: COPY.shared.failure.stale },
      ],
      rows: 1,
    });
  });
});

/** The passkey a removal below takes away, and the device it signed in; the acting device signed in with another. */
const REMOVED = "fl-passkey-db-removed";

/** A third passkey, which signed in a device of its own and stays. */
const KEPT = "fl-passkey-db-kept";

describe("the sessions a removal ends, against a real database", () => {
  const opens = async (cookie: string) => (await auth.api.getSession({ headers: new Headers({ ...ORIGIN, cookie }) })) !== null;

  /* Two devices besides the acting one that the removed passkey did not sign in: ending every session
     but the acting one would also pass a case holding only the removed passkey's. */
  it("ends the session the removed passkey made and keeps those another passkey or a code made", async () => {
    const other = await steppedUpAdmin(REMOVED);
    const third = await steppedUpAdmin(KEPT);
    const own = await steppedUpAdmin();
    const byCode = cookieHeader(await signInByCode(auth, ADMIN_EMAIL));
    const [first] = await seedPasskeys(own.userId, 3, [REMOVED, KEPT]);
    assert.ok(first);
    requestHeaders = new Headers({ ...ORIGIN, cookie: own.cookie });

    cacheCalls.length = 0;
    expect(await removePasskeyAction({ id: first, holder: ADMIN_EMAIL })).toStrictEqual({ ok: true, value: "otherDevices" });
    expect([await opens(other.cookie), await opens(third.cookie), await opens(byCode), await opens(own.cookie)]).toStrictEqual([
      false,
      true,
      true,
      true,
    ]);
    // Another device's passkey: this page reads the sign-in store again, which nothing cached holds.
    expect(cacheCalls.map(({ name }) => name)).toStrictEqual(["refresh"]);
  });

  /* Another device's `updatedAt` refresh, landing while the first run's sign-out runs: the delete
     before the sign-out rolls back with it, or the run the adapter retries finds its passkey gone and
     answers the stale refusal. Once, because a conflict on every run is retried for the driver's
     120 s. */
  it("rolls the removal's first run back whole where its sign-out meets another write to the sessions", async () => {
    const other = await steppedUpAdmin(REMOVED);
    const own = await steppedUpAdmin();
    const [first] = await seedPasskeys(own.userId, 2, [REMOVED]);
    assert.ok(first);
    requestHeaders = new Headers({ ...ORIGIN, cookie: own.cookie });
    let runs = 0;
    signingOut = async () => {
      runs += 1;
      if (runs === 1)
        await authDb()
          .collection("session")
          .updateMany({}, { $set: { updatedAt: new Date() } });
    };

    const answer = await removePasskeyAction({ id: first, holder: ADMIN_EMAIL });

    expect({
      answer,
      runs,
      rows: (await passkeyRows()).length,
      open: [await opens(other.cookie), await opens(own.cookie)],
      warnings: warnings(),
    }).toStrictEqual({ answer: { ok: true, value: "otherDevices" }, runs: 2, rows: 1, open: [false, true], warnings: [] });
  });

  // A failure the adapter does not retry rolls the delete back with it, before any commit.
  it("rolls back and answers the generic failure where the sign-out fails for another reason", async () => {
    const other = await steppedUpAdmin(REMOVED);
    const own = await steppedUpAdmin();
    const [first] = await seedPasskeys(own.userId, 2, [REMOVED]);
    assert.ok(first);
    requestHeaders = new Headers({ ...ORIGIN, cookie: own.cookie });
    signingOut = async () => {
      throw new Error("planted");
    };

    const answer = await removePasskeyAction({ id: first, holder: ADMIN_EMAIL });

    expect({
      answer,
      rows: (await passkeyRows()).length,
      open: [await opens(other.cookie), await opens(own.cookie)],
      warnings: warnings(),
    }).toStrictEqual({ answer: UNEXPECTED, rows: 2, open: [true, true], warnings: [] });
  });
});
