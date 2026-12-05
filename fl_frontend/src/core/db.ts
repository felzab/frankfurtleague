import "server-only";

import { setTimeout as pause } from "node:timers/promises";

import { MongoClient, ServerApiVersion } from "mongodb";

import { mongodbUri } from "./config";

// One bound per stage, taken again by every attempt the driver retries, so an admin action, reading the session in the
// proxy's slide, its guard and its render, waits several times this on a slow store.
const STAGE_BOUND_MS = 3000;

const options = {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  },
  // An unreachable store, bound tighter than the backend's `SERVER_SELECTION_TIMEOUT_MS`, which only its boot waits on.
  serverSelectionTimeoutMS: STAGE_BOUND_MS,
  // A checkout from the pool, which waits out the opening of the connection it hands over: a store
  // that accepts and never answers a handshake.
  waitQueueTimeoutMS: STAGE_BOUND_MS,
  // One connection's opening and handshake, which holds one of the pool's two `maxConnecting` slots past the checkout's
  // bound and times the monitor's checks too, so a store whose handshake takes longer reads as down.
  connectTimeoutMS: STAGE_BOUND_MS,
  // Each send and receive on an open connection: a read or a commit the store never answers, and
  // the index build.
  socketTimeoutMS: STAGE_BOUND_MS,
  // Nothing bounds a transaction whole: `withTransaction` retries a conflict and resends a lost commit for up to 120 s,
  // which no stage's option shortens and the adapter's documented `timeoutMS` does not reach in this driver.
};

/**
 * Where the process holds its one client, under a runtime-wide symbol, since each server bundle may evaluate its own copy
 * of this module and the boot's repair below must reach the client every copy reads.
 */
const CLIENT = Symbol.for("fl.signInStore");

const holder = globalThis as { [CLIENT]?: MongoClient };

/**
 * The one client this process opens, built on the first call rather than at import: `next build` and
 * the unit tier import this module holding no URI, and the driver connects on first use either way.
 */
export function signInStore(): MongoClient {
  holder[CLIENT] ??= new MongoClient(mongodbUri(), options);
  return holder[CLIENT];
}

/**
 * Opens the store's client at the boot, and again at the driver's least heartbeat interval until it opens, since the
 * driver builds no topology of its own after a failed connect; it never rejects or logs, each session read logging instead.
 */
export async function connectSignInStore(): Promise<void> {
  const store = signInStore();
  for (;;) {
    try {
      await store.connect();
      return;
    } catch {
      // Unreferenced: a store that never answers must not hold open a process that would otherwise exit.
      await pause(store.options.minHeartbeatFrequencyMS, undefined, { ref: false });
    }
  }
}
