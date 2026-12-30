import { assert, describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { SITE_CACHE_TAG } from "@/core/siteCache";
import { answerTheLookup } from "@/test-support/authDoubles";
import { serveBackend } from "@/test-support/backend";
import { cacheCalls, forgottenLinks } from "@/test-support/nextRequest";
import { signedInRequest } from "@/test-support/session";
import { NO_RECORDS } from "@/test-support/subjectFixtures";
import { thrownRedirect } from "@/test-support/thrownRedirect";

const HOLDER = "ganz-weg@example.org";

const ERASURE_LINK_FORGOTTEN = { value: undefined, path: "/erasure" };

const backend = serveBackend(({ method, path }) =>
  method === "POST" && path === "/identity/self/erasure" ? new Response(null, { status: 204 }) : undefined,
);
const { arriveAs, store, outbox: mail } = signedInRequest({ email: HOLDER });

const { eraseAccount } = await import("./eraseAccount");
const { requestErasure } = await import("@/app/account/(pages)/signin/signInActs");

/** The token of the link the account page's press mails the person signed in. */
async function mailedToken(): Promise<string> {
  const requested = await requestErasure({ holder: HOLDER });
  expect(requested.ok, `the account page's press answered ${JSON.stringify(requested)}`).toBe(true);
  const token = /\/erasure\?token=([0-9a-z]+)/.exec(mail.sent.at(-1)?.text ?? "")?.[1];
  assert.ok(token !== undefined, "the mail carries no link to the page");
  return token;
}

const held = () => ({ user: store.user.length, passkeys: store.passkey.length });

const linkStands = (token: string) => store.verification.some((row) => row.identifier === `delete-account-${token}`);

/** Holds that a press ends in Next's redirect to the done page, which the action throws rather than answers. */
async function ledToTheDonePage(pressed: Promise<unknown>): Promise<void> {
  expect((await thrownRedirect(pressed)).address, "the press led to no done page").toBe(ROUTES.accountErased.path());
}

// Each a loss nobody would see: an account deleted with its records left, a deletion the cache keeps serving, the last
// owner gone, a link spent by a refusal the person can no longer repair, a used link left in a shared browser.
describe("a person's own account deletion through the mailed link's page", () => {
  it("erases the records under the person's actor, deletes the account, clears the site's tag and leads to the done page", async () => {
    const token = await mailedToken();
    // The link's own request cleared it too, mailing being a write.
    cacheCalls.length = 0;

    await ledToTheDonePage(eraseAccount({ token, holder: HOLDER }));

    expect(
      backend.sent.map(({ method, headers }) => [method, headers.has("x-fl-actor")]),
      "the erasure was not sent once, as a write naming its person",
    ).toStrictEqual([["POST", true]]);
    expect(held()).toStrictEqual({ user: 0, passkeys: 0 });
    expect(cacheCalls.filter(({ name }) => name === "updateTag").flatMap(({ args }) => args)).toStrictEqual([SITE_CACHE_TAG]);
    expect(forgottenLinks(), "the used link stayed in the browser for its hour").toStrictEqual([ERASURE_LINK_FORGOTTEN]);
    // The person pressed this deletion and the done page says it went: the notice is owed only for one they did not press.
    expect(
      mail.owed.map(({ data }) => data.kind),
      "the person's own deletion owed the notice of one they did not press",
    ).not.toContain("deletion_notice");
  });

  it("refuses the league's owner before the link is spent, and deletes on the same link after a handover", async () => {
    await arriveAs({ email: HOLDER, records: { admin_tier: "owner" }, admin: true });
    const token = await mailedToken();

    expect(await eraseAccount({ token, holder: HOLDER })).toStrictEqual({ ok: false, reason: SERVER_COPY.refusalLine.owner_erasure });
    expect(backend.sent, "the erasure was asked for although the subject read the owner").toStrictEqual([]);
    assert.ok(linkStands(token), "the refused press spent the link, which the owner can no longer open");
    expect(forgottenLinks(), "the refused press forgot the link").toStrictEqual([]);

    answerTheLookup(() => ({ ...NO_RECORDS, account: true }));
    await ledToTheDonePage(eraseAccount({ token, holder: HOLDER }));
    expect(held()).toStrictEqual({ user: 0, passkeys: 0 });
    expect(forgottenLinks(), "the completed press kept the link").toStrictEqual([ERASURE_LINK_FORGOTTEN]);
  });

  it("ends a link the library refuses as the link no longer valid, erasing nothing", async () => {
    const answer = await eraseAccount({ token: "no-mailed-link", holder: HOLDER });

    expect(answer).toMatchObject({ ok: true, value: { title: COPY.template.linkInvalid } });
    expect(backend.sent).toStrictEqual([]);
    expect(held()).toStrictEqual({ user: 1, passkeys: 0 });
  });
});
