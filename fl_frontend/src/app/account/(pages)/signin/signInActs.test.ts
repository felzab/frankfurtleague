import { beforeEach, describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { refusal, serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

const PRESENT = "lena@example.org";
const NEW = "lena.neu@example.org";
const PAGE = { holder: PRESENT, email: NEW };

const ADDRESS_CHANGE_PATH = "/account/address_change";
/** What the backend was asked to change, and the account's address in the store at that moment. */
let addressChanges: { to: unknown; dryRun: boolean; account: string | undefined }[] = [];
let changeRefused = false;

serveBackend(({ search, path, body }) => {
  if (path !== ADDRESS_CHANGE_PATH) return undefined;
  const dryRun = search.get("dry_run") === "true";
  addressChanges.push({ to: (body as { email?: unknown }).email, dryRun, account: store.user[0]?.email });
  return changeRefused && !dryRun ? refusal("address_change_taken") : new Response(null, { status: 204 });
});
const { arriveAs, store, outbox: mail } = signedInRequest({ email: PRESENT });

const { changeAddress, provePrevious, requestErasure, startAddressChange } = await import("./signInActs");

beforeEach(() => {
  addressChanges = [];
  changeRefused = false;
});

// The losses nobody would see: a deletion link mailed for an account the page was not drawn for, or one reported as mailed
// that never went.
describe("the sign-in page's acts, behind the account's guard", () => {
  /* A tab drawn for one account, the browser signed in as another since: the act would run as the second account and
     report success on the first one's page. */
  it("refuses a deletion's press posted from a page drawn for another address, mailing nothing", async () => {
    const stale = { holder: "frueher-angemeldet@example.org" };

    expect(await requestErasure(stale)).toStrictEqual({ ok: false, reason: COPY.shared.failure.signInExpired });
    expect(mail.sent, "the stale page had a deletion link mailed").toStrictEqual([]);
  });

  it("refuses the sixth deletion press of an hour, mailing five links", async () => {
    const answers = [];
    for (let press = 0; press < 6; press += 1) answers.push(await requestErasure({ holder: PRESENT }));

    expect(answers.map(({ ok }) => ok)).toStrictEqual([true, true, true, true, true, false]);
    expect(answers[5]).toStrictEqual({ ok: false, reason: COPY.shared.failure.tooManyAttempts });
    expect(mail.sent.length).toBe(5);
  });
});

// The harm: an address changed on one mailbox's word alone, a phone left unlocked holding the session, or a sign-in moved
// to an address none of the league's records name.
describe("a person's own change of address", () => {
  // Another device, then the one that makes the change.
  beforeEach(() => arriveAs({ email: PRESENT }));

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
