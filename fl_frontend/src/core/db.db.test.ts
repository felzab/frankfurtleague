import { isAPIError } from "better-auth/api";
import { assert, describe, expect, it } from "vitest";

import { ADMIN_EMAIL, configDouble, cookieHeader, ORIGIN, overriding, registerAuthDoubles, signInByCode } from "@/test-support/authDoubles";
import { endedWithin, STAGE_BOUND, startReplicaSet } from "@/test-support/replicaSet";
import { signInIndexesForTheFile } from "@/test-support/signInIndexes";
import { captureLog } from "@/test-support/stdoutCapture";
import { StoreRelay } from "@/test-support/storeRelay";

import type { MongoClient } from "mongodb";

const { mongod, closing } = await startReplicaSet();

const relay = new StoreRelay(mongod);
closing(() => relay.close());
const RELAYED_URL = `mongodb://127.0.0.1:${await relay.listen()}/?directConnection=true`;

const log = captureLog();

// The real store module, which the auth doubles replace by default: the client under test is the one it builds.
const PRODUCTION_DB = "@/core/db";

registerAuthDoubles({
  core: {
    config: configDouble({}, { mongodbUri: () => RELAYED_URL }),
    db: overriding(PRODUCTION_DB, {}),
  },
});

// Imported here rather than at the top: `vi.doMock` reaches only the modules imported after it.
const { signInStore } = (await import(PRODUCTION_DB)) as { signInStore: () => MongoClient };
const client = signInStore();
closing(() => client.close());
const { auth } = await import("./auth/library");
const { readServedSession } = await import("./auth/session");
const authIndexes = await import("./authIndexes");
const { MONGO_DB_NAME, buildAuthIndexes } = authIndexes;

signInIndexesForTheFile(authIndexes, mongod);

describe("the sign-in store's client bounds every operation it sends", () => {
  /* The read every admin request makes twice, in the proxy and in each guard, ended by the socket's bound and its retry's
     checkout, a failed read throwing rather than reading as no session. */
  it("ends a session read the store never answers within its socket's bound and its retry's", async () => {
    const headers = new Headers({ ...ORIGIN, cookie: cookieHeader(await signInByCode(auth, ADMIN_EMAIL)) });

    // The control: the same read answers through the relay while it passes requests on.
    const answered = await readServedSession(headers);
    expect(answered?.user.email).toBe(ADMIN_EMAIL);

    const outcome = await relay.hang(() => endedWithin(STAGE_BOUND * 2, "the hung read", () => readServedSession(headers)));

    assert.ok(isAPIError(outcome) && outcome.status === "INTERNAL_SERVER_ERROR", `the hung read settled with ${String(outcome)}`);
  });
});

describe("the sign-in store's indexes recover with the store", () => {
  /* The client opened before the outage, so its topology is the one recovering, and the driver marks
     that recovery with no `open`: only a new topology emits one. */
  it("builds an index again once a store that stopped answering after the first open answers again", async ({ task }) => {
    const sessions = client.db(MONGO_DB_NAME).collection("session");
    await sessions.dropIndex("expiresAt_1");
    let opens = 0;
    const counted = () => {
      opens += 1;
    };
    client.on("open", counted);

    try {
      log.clear();
      // A severed store fails each index of a collection on its own server selection, under its own bound.
      await relay.sever(() => buildAuthIndexes());
      assert.ok(
        log.errors().some(({ message, fields }) => message === "auth.index_unbuilt" && fields["index"] === "expiresAt_1"),
        `the run met no outage: ${JSON.stringify(log.errors())}`,
      );
      const indexed = async () => (await sessions.indexes()).some(({ name }) => name === "expiresAt_1");

      // Production asks again on every writable heartbeat until a build succeeds, so the case waits for the index, within
      // its own time limit, rather than for a count of attempts.
      await expect
        .poll(indexed, { timeout: task.timeout, interval: 200, message: "the index was not built again once the store answered" })
        .toBe(true);
      // The rebuild's other indexes may still be on the wire: a run queues behind the one in flight, so the file's
      // close meets no build to cut.
      await buildAuthIndexes();
      expect(opens, "the client emitted `open`, so this drove a new topology rather than a recovered one").toBe(0);
    } finally {
      client.off("open", counted);
      log.clear();
    }
  });
});
