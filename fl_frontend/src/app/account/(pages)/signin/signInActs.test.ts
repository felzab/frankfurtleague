import { describe, expect, it } from "vitest";

import { memoryAdapterDouble, memoryStore, ORIGIN, registerAuthDoubles, sessionByCode } from "@/test-support/authDoubles";
import { serveBackend } from "@/test-support/backend";
import { arriveWith, doubleNextRequest } from "@/test-support/nextRequest";
import { answerAt, NO_RECORDS, SEAT } from "@/test-support/subjectFixtures";

const STORE = "__flSignInActsStore";

doubleNextRequest();
const mail = registerAuthDoubles({
  specifiers: {
    "@better-auth/mongo-adapter": memoryAdapterDouble(STORE),
  },
});

const store = memoryStore(STORE);

const ADDRESS_CHANGE_PATH = "/api/account/address_change";
const addressChanges: string[] = [];

serveBackend(({ method, path: endpoint }) => {
  // Under the base path the client sends it on, as the cases spell every path they compare.
  const path = `/api${endpoint}`;
  if (path === ADDRESS_CHANGE_PATH) {
    addressChanges.push(method);
    return { id: "a1", valid_until: "2026-11-05T12:00:00Z", email: "neu@example.org" };
  }

  return answerAt(path, { ...NO_RECORDS, seats: [SEAT], account: true });
});

// Imported here rather than at the top: `vi.doMock` reaches only the modules imported after it.
const { requestErasure, withdrawAddressChange } = await import("./signInActs");
const { COPY } = await import("@/core/copy/shared");
const { auth } = await import("@/core/auth/library");

/** Answers every guard below as one request would: the cookie they read off `headers()`. */
function arriveAs(cookie: string): void {
  arriveWith({ ...ORIGIN, cookie });
}

// The loss nobody would see: a deletion link mailed, or a change withdrawn, past a list's page.
describe("the sign-in page's acts, behind the account's guard", () => {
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
