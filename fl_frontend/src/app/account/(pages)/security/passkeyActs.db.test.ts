import { randomUUID } from "node:crypto";

import { assert, beforeEach, describe, expect, it } from "vitest";

import {
  ADMIN_EMAIL,
  configDouble,
  cookieHeader,
  faultingAdapter,
  ORIGIN,
  overriding,
  registerAuthDoubles,
  signInByCode,
} from "@/test-support/authDoubles";
import { emptyStore } from "@/test-support/emptyStore";
import { arriveWith, cacheCalls, doubleNextRequest } from "@/test-support/nextRequest";
import { replicaSetUrl, startReplicaSet } from "@/test-support/replicaSet";
import { signInIndexesForTheFile } from "@/test-support/signInIndexes";

import type { mongodbAdapter } from "@better-auth/mongo-adapter";

// A replica set: the property under test is a transaction's.
const { mongod, closing } = await startReplicaSet();

// The set advertises its container-internal address, which topology discovery would follow and find nothing.
const MONGO_URL = replicaSetUrl(mongod);

/** Runs ahead of the removal's sign-out, inside its transaction. */
let signingOut: () => Error | undefined = () => undefined;

type AdapterFactory = typeof mongodbAdapter;

/* The real adapter over the real client, whose deletion of sessions a case may fail. */
const ADAPTER_DOUBLE = overriding("@better-auth/mongo-adapter", {
  mongodbAdapter:
    ({ mongodbAdapter: real }) =>
    (...given: Parameters<AdapterFactory>) =>
    (options: Parameters<ReturnType<AdapterFactory>>[0]) =>
      faultingAdapter((real as AdapterFactory)(...given)(options), (operation, { model }) =>
        operation === "deleteMany" && model === "session" ? signingOut() : undefined,
      ),
});

doubleNextRequest();
registerAuthDoubles({
  core: { config: configDouble({}, { mongodbUri: () => MONGO_URL }), db: overriding("@/core/db") },
  specifiers: { "@better-auth/mongo-adapter": ADAPTER_DOUBLE },
});

// Imported here rather than at the top: `vi.doMock` reaches only the modules imported after it.
const { auth } = await import("@/core/auth/library");
const authIndexes = await import("@/core/authIndexes");
const { MONGO_DB_NAME } = authIndexes;
const { removePasskey } = await import("./passkeyActs");

const realClient = (await import("@/core/db")).signInStore();
closing(() => realClient.close());
const authDb = () => realClient.db(MONGO_DB_NAME);

signInIndexesForTheFile(authIndexes, mongod);

beforeEach(async () => {
  signingOut = () => undefined;
  await emptyStore(authDb());
});

const OWN_CREDENTIAL = "fl-passkey-db-own";

/** The stamp a passkey assertion writes, set on the session this call minted and on no earlier one. */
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

/** Rows in the plugin's own shape, the last being the acting device's passkey, which every guard asks for. */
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

const UNEXPECTED = { ok: false, reason: COPY.shared.failure.unexpected };

describe("two removals by one administrator in turn, against a real database", () => {
  // The count inside the removal's transaction keeps an administrator's last passkey, their only way into the administration.
  it("removes the first of two passkeys and refuses the second as the last", async () => {
    const { cookie, userId } = await steppedUpAdmin();
    const [first, last] = await seedPasskeys(userId, 2);
    assert.ok(first && last);
    arriveWith({ ...ORIGIN, cookie });

    const answers = [await removePasskey({ id: first, holder: ADMIN_EMAIL }), await removePasskey({ id: last, holder: ADMIN_EMAIL })];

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

const REMOVED = "fl-passkey-db-removed";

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
    arriveWith({ ...ORIGIN, cookie: own.cookie });

    expect(await removePasskey({ id: first, holder: ADMIN_EMAIL })).toStrictEqual({ ok: true, value: "otherDevices" });
    expect([await opens(other.cookie), await opens(third.cookie), await opens(byCode), await opens(own.cookie)]).toStrictEqual([
      false,
      true,
      true,
      true,
    ]);
    // Another device's passkey: this page reads the sign-in store again, which nothing cached holds.
    expect(cacheCalls.map(({ name }) => name)).toStrictEqual(["refresh"]);
  });

  // A failure the adapter does not retry rolls the delete back with it, before any commit.
  it("rolls back and answers the generic failure where the sign-out fails for another reason", async () => {
    const other = await steppedUpAdmin(REMOVED);
    const own = await steppedUpAdmin();
    const [first] = await seedPasskeys(own.userId, 2, [REMOVED]);
    assert.ok(first);
    arriveWith({ ...ORIGIN, cookie: own.cookie });
    signingOut = () => new Error("planted");

    const answer = await removePasskey({ id: first, holder: ADMIN_EMAIL });

    expect({
      answer,
      rows: (await passkeyRows()).length,
      open: [await opens(other.cookie), await opens(own.cookie)],
    }).toStrictEqual({ answer: UNEXPECTED, rows: 2, open: [true, true] });
  });
});
