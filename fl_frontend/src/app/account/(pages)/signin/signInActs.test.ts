import { beforeEach, describe, expect, it } from "vitest";

import { memoryAdapterDouble, memoryStore, ORIGIN, registerAuthDoubles, sessionByCode } from "@/test-support/authDoubles";
import { serveBackend } from "@/test-support/backend";
import { arriveWith, doubleNextRequest } from "@/test-support/nextRequest";
import { answerAt, NO_RECORDS, SEAT } from "@/test-support/subjectFixtures";

import type { LookupFixture } from "@/test-support/subjectFixtures";

const STORE = "__flSignInActsStore";

doubleNextRequest();
const mail = registerAuthDoubles({
  specifiers: {
    "@better-auth/mongo-adapter": memoryAdapterDouble(STORE),
  },
});

const store = memoryStore(STORE);

const HELD = new Map<string, LookupFixture>();

const ADDRESS_CHANGE_PATH = "/api/account/address_change";
const addressChanges: string[] = [];

serveBackend(({ method, path: endpoint, body }) => {
  // Under the base path the client sends it on, as the cases spell every path they compare.
  const path = `/api${endpoint}`;
  if (path === ADDRESS_CHANGE_PATH) {
    addressChanges.push(method);
    return { id: "a1", valid_until: "2026-11-05T12:00:00Z", email: "neu@example.org" };
  }

  const { email } = (body ?? {}) as { email?: string };
  const fixture = HELD.get(email ?? "") ?? { ...NO_RECORDS, seats: [SEAT], account: true };
  return answerAt(path, fixture);
});

// Imported here rather than at the top: `vi.doMock` reaches only the modules imported after it.
const { requestErasure, withdrawAddressChange } = await import("./signInActs");
const { COPY } = await import("@/core/copy/shared");
const { auth } = await import("@/core/auth/library");

beforeEach(() => {
  store.passkey.length = 0;
  store.verification.length = 0;
  addressChanges.length = 0;
  HELD.clear();
});

/** Answers every guard below as one request would: the cookie they read off `headers()`. */
function arriveAs(cookie: string): void {
  arriveWith({ ...ORIGIN, cookie });
}

// Each a loss nobody would see: a deletion link mailed from a session a mailbox made, a change withdrawn past a list's
// page.
describe("the sign-in page's acts, behind the account's guard", () => {
  /* The person guard admits an address holding a grant on its mailed code alone, reporting it no administrator: the
     account's acts are the administrator's lane's to admit. */
  it("refuses an administrator's session made by a mailed code alone the erasure's link, mailing none", async () => {
    const email = "verwalterin-per-code@example.org";
    HELD.set(email, { ...NO_RECORDS, admin_tier: "administration", granted_since: "2026-01-01T00:00:00Z", account: false });
    const { cookie } = await sessionByCode(auth, store, email);
    arriveAs(cookie);
    const mailed = mail.sent.length;

    expect(await requestErasure({ holder: email })).toStrictEqual({ ok: false, reason: COPY.shared.failure.signInExpired });
    expect(mail.sent.length, "the mailbox's session had a deletion link mailed").toBe(mailed);
  });

  /* A tab drawn for one account, the browser signed in as another since: the act would run as the second account and
     report success on the first one's page. */
  it("refuses every untouched act posted from a page drawn for another address, mailing and withdrawing nothing", async () => {
    const { cookie } = await sessionByCode(auth, store, "jetzt-angemeldet@example.org");
    arriveAs(cookie);
    const mailed = mail.sent.length;
    const stale = { holder: "frueher-angemeldet@example.org" };

    expect(await requestErasure(stale)).toStrictEqual({ ok: false, reason: COPY.shared.failure.signInExpired });
    expect(await withdrawAddressChange(stale)).toStrictEqual({ ok: false, reason: COPY.shared.failure.signInExpired });
    expect(mail.sent.length, "the stale page had a deletion link mailed").toBe(mailed);
    expect(addressChanges, "the stale page withdrew the signed-in account's change").toStrictEqual([]);
  });
});
