import { assert, beforeEach, describe, expect, it } from "vitest";

import { ROUTES } from "@/core/routes";
import { SITE_CACHE_TAG } from "@/core/siteCache";
import {
  configDouble,
  madeByPasskey,
  memoryAdapterDouble,
  memoryStore,
  ORIGIN,
  registerAuthDoubles,
  sessionByCode,
} from "@/test-support/authDoubles";
import { serveBackend } from "@/test-support/backend";
import { arriveWith, cacheCalls, doubleNextRequest, forgottenLinks } from "@/test-support/nextRequest";
import { answerAt, NO_RECORDS, SEAT } from "@/test-support/subjectFixtures";
import { thrownRedirect } from "@/test-support/thrownRedirect";

import type { SessionRow } from "@/test-support/authDoubles";
import type { LookupFixture } from "@/test-support/subjectFixtures";

const ERASURE_LINK_FORGOTTEN = { value: undefined, path: "/erasure" };

const STORE = "__flAccountErasureStore";

doubleNextRequest();
const mail = registerAuthDoubles({
  // The admin key the person lane's erasure is sent under, beside the system key the gate reads with.
  core: {
    config: configDouble({}, { internalApiKeyAdmin: () => "fabricated-admin-not-a-credential" }),
  },
  specifiers: {
    "@better-auth/mongo-adapter": memoryAdapterDouble(STORE),
  },
});

const store = memoryStore(STORE);

const HELD = new Map<string, LookupFixture>();

const erasures: { method: string; actor: string | null }[] = [];

const ERASURE_PATH = "/api/identity/self/erasure";

serveBackend(({ method, path: endpoint, headers, body }) => {
  // Under the base path the client sends it on, as the cases spell every path they compare.
  const path = `/api${endpoint}`;
  if (path === ERASURE_PATH) {
    erasures.push({ method, actor: headers.get("x-fl-actor") });
    return new Response(null, { status: 204 });
  }

  const { email } = (body ?? {}) as { email?: string };
  const fixture = HELD.get(email ?? "") ?? { ...NO_RECORDS, seats: [SEAT], account: true };
  return answerAt(path, fixture);
});

// Imported here rather than at the top: `vi.doMock` reaches only the modules imported after it.
const { eraseAccount } = await import("./eraseAccount");
const { requestErasure } = await import("@/app/account/(pages)/signin/signInActs");
const { COPY } = await import("@/core/copy/shared");
const { SERVER_COPY } = await import("@/core/serverCopy");
const { auth } = await import("@/core/auth/library");

beforeEach(() => {
  store.passkey.length = 0;
  store.verification.length = 0;
  erasures.length = 0;
  HELD.clear();
});

/** Answers every guard below as one request would: the cookie they read off `headers()`. */
function arriveAs(cookie: string): void {
  arriveWith({ ...ORIGIN, cookie });
}

async function withLink(email: string): Promise<{ row: SessionRow; token: string; holder: string }> {
  const { cookie, row } = await sessionByCode(auth, store, email);
  arriveAs(cookie);

  const requested = await requestErasure({ holder: email });
  expect(requested.ok, `the account page's press answered ${JSON.stringify(requested)}`).toBe(true);
  const found = /\/erasure\?token=([0-9a-z]+)/.exec(mail.sent.findLast((sent) => sent.to === email)?.text ?? "");
  assert.ok(found?.[1] !== undefined, "the mail carries no link to the page");

  return { row, token: found[1], holder: email };
}

const heldOf = (userId: string) => ({
  user: store.user.filter((user) => user.id === userId).length,
  passkeys: store.passkey.filter((passkey) => passkey.userId === userId).length,
});

const linkStands = (token: string) => store.verification.some((held) => held.identifier === `delete-account-${token}`);

/** Whether a press ended in Next's redirect to the done page, which the action throws rather than answers. */
async function ledToTheDonePage(pressed: Promise<unknown>): Promise<void> {
  expect((await thrownRedirect(pressed)).address, "the press led to no done page").toBe(ROUTES.accountErased.path());
}

async function ownerWithLink(email: string): Promise<{ row: SessionRow; token: string; holder: string }> {
  HELD.set(email, {
    ...NO_RECORDS,
    admin_tier: "owner",
    granted_since: "2026-01-01T00:00:00Z",
    account: false,
  });
  const byPasskey = await sessionByCode(auth, store, email);
  madeByPasskey(store, byPasskey.row);
  arriveAs(byPasskey.cookie);
  expect((await requestErasure({ holder: email })).ok, "the owner's passkey session mailed no link").toBe(true);
  const found = /\/erasure\?token=([0-9a-z]+)/.exec(mail.sent.findLast((sent) => sent.to === email)?.text ?? "");
  assert.ok(found?.[1] !== undefined, "the mail carries no link to the page");

  return { row: byPasskey.row, token: found[1], holder: email };
}

// Each a loss nobody would see: an account deleted with its records left, a deletion the cache keeps serving, the last
// owner gone, a link spent by a refusal the person can no longer repair, a used link left in a shared browser.
describe("a person's own account deletion through the mailed link's page", () => {
  it("erases the records under the person's actor, deletes the account, clears the site's tag and leads to the done page", async () => {
    const { row, token, holder } = await withLink("ganz-weg@example.org");
    // The link's own request cleared it too, mailing being a write.
    cacheCalls.length = 0;

    await ledToTheDonePage(eraseAccount({ token, holder }));

    expect(
      erasures.map(({ method, actor }) => [method, actor !== null]),
      "the erasure was not sent once, as a write naming its person",
    ).toStrictEqual([["POST", true]]);
    expect(heldOf(row.userId)).toStrictEqual({ user: 0, passkeys: 0 });
    expect(cacheCalls.filter(({ name }) => name === "updateTag").flatMap(({ args }) => args)).toStrictEqual([SITE_CACHE_TAG]);
    expect(forgottenLinks(), "the used link stayed in the browser for its hour").toStrictEqual([ERASURE_LINK_FORGOTTEN]);
    // The person pressed this deletion and the done page says it went: the notice is owed only for one they did not press.
    expect(
      mail.owed.map(({ data }) => data.kind),
      "the person's own deletion owed the notice of one they did not press",
    ).not.toContain("deletion_notice");
  });

  it("refuses the league's owner before the link is spent, and deletes on the same link after a handover", async () => {
    const email = "letzte-inhaberin@example.org";
    const { row, token, holder } = await ownerWithLink(email);

    expect(await eraseAccount({ token, holder })).toStrictEqual({ ok: false, reason: SERVER_COPY.refusalLine.owner_erasure });
    expect(erasures, "the erasure was asked for although the subject read the owner").toStrictEqual([]);
    assert.ok(linkStands(token), "the refused press spent the link, which the owner can no longer open");
    expect(forgottenLinks(), "the refused press forgot the link").toStrictEqual([]);

    HELD.set(email, { ...NO_RECORDS, seats: [SEAT], account: true });
    await ledToTheDonePage(eraseAccount({ token, holder }));
    expect(heldOf(row.userId)).toStrictEqual({ user: 0, passkeys: 0 });
    expect(forgottenLinks(), "the completed press kept the link").toStrictEqual([ERASURE_LINK_FORGOTTEN]);
  });

  it("ends a link the library refuses as the link no longer valid, erasing nothing", async () => {
    const { row, holder } = await withLink("falscher-link@example.org");

    const answer = await eraseAccount({ token: "no-mailed-link", holder });

    expect(answer).toMatchObject({ ok: true, value: { title: COPY.template.linkInvalid } });
    expect(erasures).toStrictEqual([]);
    expect(heldOf(row.userId)).toStrictEqual({ user: 1, passkeys: 0 });
  });
});
