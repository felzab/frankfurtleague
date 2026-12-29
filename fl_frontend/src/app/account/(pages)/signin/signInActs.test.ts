import { beforeEach, describe, expect, it } from "vitest";

import { memoryAdapterDouble, memoryStore, ORIGIN, registerAuthDoubles, sessionByCode } from "@/test-support/authDoubles";
import { refusal, serveBackend } from "@/test-support/backend";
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
/** What the backend was asked to change, and the account's address in the store at that moment. */
let addressChanges: { to: unknown; dryRun: boolean; account: string | undefined }[] = [];
let changeRefused = false;

serveBackend(({ search, path: endpoint, body }) => {
  // Under the base path the client sends it on, as the cases spell every path they compare.
  const path = `/api${endpoint}`;
  if (path === ADDRESS_CHANGE_PATH) {
    const dryRun = search.get("dry_run") === "true";
    addressChanges.push({ to: (body as { email?: unknown }).email, dryRun, account: store.user[0]?.email });
    return changeRefused && !dryRun ? refusal("address_change_taken") : new Response(null, { status: 204 });
  }

  return answerAt(path, { ...NO_RECORDS, seats: [SEAT], account: true });
});

// Imported here rather than at the top: `vi.doMock` reaches only the modules imported after it.
const { changeAddress, provePrevious, requestErasure, startAddressChange } = await import("./signInActs");
const { COPY } = await import("@/core/copy/shared");
const { auth } = await import("@/core/auth/library");

/** Answers every guard below as one request would: the cookie they read off `headers()`. */
function arriveAs(cookie: string): void {
  arriveWith({ ...ORIGIN, cookie });
}

// The loss nobody would see: a deletion link mailed, or an address changed, past a list's page.
describe("the sign-in page's acts, behind the account's guard", () => {
  /* A tab drawn for one account, the browser signed in as another since: the act would run as the second account and
     report success on the first one's page. */
  it("refuses every untouched act posted from a page drawn for another address, mailing and changing nothing", async () => {
    const { cookie } = await sessionByCode(auth, store, "jetzt-angemeldet@example.org");
    arriveAs(cookie);
    const mailed = mail.sent.length;
    const stale = { holder: "frueher-angemeldet@example.org" };

    expect(await requestErasure(stale)).toStrictEqual({ ok: false, reason: COPY.shared.failure.signInExpired });
    expect(await changeAddress({ ...stale, email: "neu@example.org", code: "123456" })).toStrictEqual({
      ok: false,
      reason: COPY.shared.failure.signInExpired,
    });
    expect(mail.sent.length, "the stale page had a deletion link mailed").toBe(mailed);
    expect(addressChanges, "the stale page changed the signed-in account's address").toStrictEqual([]);
  });
});

// The harm: an address changed on one mailbox's word alone, a phone left unlocked holding the session, or a sign-in moved
// to an address none of the league's records name.
describe("a person's own change of address", () => {
  const PRESENT = "lena@example.org";
  const NEW = "lena.neu@example.org";
  const PAGE = { holder: PRESENT, email: NEW };

  beforeEach(async () => {
    for (const rows of Object.values(store)) rows.length = 0;
    // Another device, then the one that makes the change.
    await sessionByCode(auth, store, PRESENT);
    arriveAs((await sessionByCode(auth, store, PRESENT)).cookie);
    mail.sent.length = 0;
    addressChanges = [];
    changeRefused = false;
  });

  /** The code of the one mail sent since the last call, and the mailbox it went to. */
  const mailed = () => {
    const [message, ...more] = mail.sent.splice(0);
    expect(more).toStrictEqual([]);
    return message === undefined ? undefined : { to: message.to, code: /^\d{6}$/m.exec(message.text)?.[0] ?? "" };
  };
  const wrong = (code: string | undefined) => (code === "000000" ? "111111" : "000000");

  it("asks the present mailbox, then the new one, and moves the records before the account, the other device signed out", async () => {
    expect(await startAddressChange(PAGE)).toMatchObject({ ok: true });
    const first = mailed();
    expect(first?.to).toBe(PRESENT);
    expect(await provePrevious({ ...PAGE, code: first?.code ?? "" })).toMatchObject({ ok: true });
    const second = mailed();
    expect(second?.to).toBe(NEW);
    expect(addressChanges, "the backend was asked for more than its dry run before both codes").toStrictEqual([
      { to: NEW, dryRun: true, account: PRESENT },
    ]);

    expect(await changeAddress({ ...PAGE, code: second?.code ?? "" })).toMatchObject({ ok: true });

    expect(addressChanges.slice(1)).toStrictEqual([{ to: NEW, dryRun: false, account: PRESENT }]);
    expect(store.user.map(({ email }) => email)).toStrictEqual([NEW]);
    expect(store.session.length).toBe(1);
  });

  it("mails the new address nothing on a wrong first code, and changes nothing on a wrong second", async () => {
    await startAddressChange(PAGE);
    const first = mailed();
    expect(await provePrevious({ ...PAGE, code: wrong(first?.code) })).toMatchObject({ ok: false });
    expect(mailed()).toBeUndefined();

    await provePrevious({ ...PAGE, code: first?.code ?? "" });
    expect(await changeAddress({ ...PAGE, code: wrong(mailed()?.code) })).toMatchObject({ ok: false });
    expect([store.user[0]?.email, addressChanges.length]).toStrictEqual([PRESENT, 1]);
  });

  it("keeps the account where the backend refuses the move", async () => {
    await startAddressChange(PAGE);
    await provePrevious({ ...PAGE, code: mailed()?.code ?? "" });
    changeRefused = true;

    expect(await changeAddress({ ...PAGE, code: mailed()?.code ?? "" })).toMatchObject({ ok: false, errorCode: "address_change_taken" });
    expect(store.user.map(({ email }) => email)).toStrictEqual([PRESENT]);
  });
});
