import { once } from "node:events";

import { describe, expect, it } from "vitest";

import { configDouble, overriding, registerAuthDoubles } from "@/test-support/authDoubles";
import { endedWithin, STAGE_BOUND, startReplicaSet } from "@/test-support/replicaSet";
import { StoreRelay } from "@/test-support/storeRelay";

import type { MongoClient } from "mongodb";

// A file of its own: the process holds one sign-in client, and the boot's connect must start on one no case has opened.
const { mongod, closing } = await startReplicaSet();

const relay = new StoreRelay(mongod);
closing(() => relay.close());
const RELAYED_URL = `mongodb://127.0.0.1:${await relay.listen()}/?directConnection=true`;

// The real store module, which the auth doubles replace by default: the client under test is the one it builds.
const PRODUCTION_DB = "@/core/db";

registerAuthDoubles({
  core: {
    config: configDouble({}, { mongodbUri: () => RELAYED_URL }),
    db: overriding(PRODUCTION_DB, {}),
  },
});

// Imported here rather than at the top: `vi.doMock` reaches only the modules imported after it.
const { signInStore, connectSignInStore } = (await import(PRODUCTION_DB)) as {
  signInStore: () => MongoClient;
  connectSignInStore: () => Promise<void>;
};
const client = signInStore();
closing(() => client.close());

describe("the boot's connect recovers from a cold start the store refused", () => {
  /* The driver closes the topology a refused connect built and builds no other on its own, so only the boot's retry
     opens the client again. */
  it("opens the client once the store answers, its first attempt having been refused", async () => {
    // Wrapped, so the refusal ends with the attempt failed rather than waiting on the connect it started.
    const { connecting } = await relay.refuse(async () => {
      const attemptFailed = once(client, "topologyClosed");
      const connected = connectSignInStore();
      await endedWithin(STAGE_BOUND, "the refused attempt", () => attemptFailed);
      return { connecting: connected };
    });

    // The attempt under way when the store answered, then the pause before the next.
    await endedWithin(STAGE_BOUND + client.options.minHeartbeatFrequencyMS, "the boot's connect", () => connecting);
    const probe = () => client.db("store_bound").collection("probe").findOne({});
    expect(await endedWithin(STAGE_BOUND, "the read after the store answered again", probe)).toBe(null);
  });
});
