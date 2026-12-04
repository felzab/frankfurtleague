import { assert, beforeEach, describe, expect, it } from "vitest";

import { memoryAdapterDouble, memoryStore, ORIGIN, registerAuthDoubles, sessionByCode } from "@/test-support/authDoubles";
import { serveBackend } from "@/test-support/backend";
import { arriveWith, doubleNextRequest } from "@/test-support/nextRequest";
import { answerAt, NO_RECORDS, SEAT } from "@/test-support/subjectFixtures";

import type { LookupFixture } from "@/test-support/subjectFixtures";

const STORE = "__flSignOutOthersStore";

doubleNextRequest();
registerAuthDoubles({
  specifiers: {
    "@better-auth/mongo-adapter": memoryAdapterDouble(STORE),
  },
});

const store = memoryStore(STORE);
/**
 * Whether the store holds `row`'s session, read by its id: a committed transaction puts a copy of each row it changed in
 * a new table, so a reference held from before it finds a rewritten row no more than a deleted one.
 */
const holdsSession = ({ id }: { id: string }): boolean => store.session.some((stored) => stored.id === id);

const HELD = new Map<string, LookupFixture>();

serveBackend(({ path: endpoint, body }) => {
  const { email } = (body ?? {}) as { email?: string };
  const fixture = HELD.get(email ?? "") ?? { ...NO_RECORDS, seats: [SEAT], account: true };
  // Under the base path the client sends it on.
  return answerAt(`/api${endpoint}`, fixture);
});

// Imported here rather than at the top: `vi.doMock` reaches only the modules imported after it.
const { signOutOthers } = await import("./signOutOthers");
const { COPY } = await import("@/core/copy/shared");
const { auth } = await import("@/core/auth/library");

beforeEach(() => {
  store.passkey.length = 0;
  store.verification.length = 0;
  HELD.clear();
});

/** Answers every guard below as one request would: the cookie they read off `headers()`. */
function arriveAs(cookie: string): void {
  arriveWith({ ...ORIGIN, cookie });
}

// Each a loss nobody would see: an administrator's other devices ended from a session a mailbox made, a device left
// signed in past a list's page.
describe("the sign-out of the account's other devices, behind the account's guard", () => {
  /* The person guard admits an address holding a grant on its mailed code alone, reporting it no administrator: the
     account's acts are the administrator's lane's to admit. */
  it("refuses an administrator's session made by a mailed code alone, ending no other device", async () => {
    const email = "verwalterin-per-code@example.org";
    HELD.set(email, { ...NO_RECORDS, admin_tier: "administration", granted_since: "2026-01-01T00:00:00Z", account: false });
    const { cookie, row } = await sessionByCode(auth, store, email);
    const other = { ...row, id: `other-${row.id}`, token: `other-${row.token}` };
    store.session.push(other);
    arriveAs(cookie);

    expect(await signOutOthers({ holder: email })).toStrictEqual({ ok: false, reason: COPY.shared.failure.signInExpired });
    assert.ok(holdsSession(other), "the mailbox's session ended the administrator's other device");
  });

  /* A tab drawn for one account, the browser signed in as another since: the act would run as the second account and
     report success on the first one's page. */
  it("refuses a press posted from a page drawn for another address, ending nothing", async () => {
    const { cookie, row } = await sessionByCode(auth, store, "jetzt-angemeldet@example.org");
    const other = { ...row, id: `other-${row.id}`, token: `other-${row.token}` };
    store.session.push(other);
    arriveAs(cookie);

    expect(await signOutOthers({ holder: "frueher-angemeldet@example.org" })).toStrictEqual({
      ok: false,
      reason: COPY.shared.failure.signInExpired,
    });
    assert.ok(holdsSession(other), "the stale page ended the signed-in account's other device");
  });

  it("ends every other session of the account however many stand, and keeps this one", async () => {
    const { cookie, row } = await sessionByCode(auth, store, "viele-geraete@example.org");
    for (let index = 0; index < 120; index += 1) store.session.push({ ...row, id: `device-${String(index)}`, token: `token-${String(index)}` });
    arriveAs(cookie);

    expect(await signOutOthers({ holder: "viele-geraete@example.org" })).toStrictEqual({ ok: true, value: undefined });
    expect(store.session.filter((session) => session.userId === row.userId)).toStrictEqual([row]);
  });
});
