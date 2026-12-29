import { assert, beforeEach, describe, expect, it } from "vitest";

import { SCHIEDSRICHTER_TEXT_VERSION, SEAT_TEXT_VERSION, SPIELER_TEXT_VERSION } from "@/core/einwilligungWordings";
import { madeByPasskey, memoryAdapterDouble, memoryStore, ORIGIN, registerAuthDoubles, sessionByCode } from "@/test-support/authDoubles";
import { serveBackend } from "@/test-support/backend";
import { arriveWith, doubleNextRequest } from "@/test-support/nextRequest";
import { posted } from "@/test-support/posted";
import { answerAt, NO_RECORDS, SEAT } from "@/test-support/subjectFixtures";

import type { LookupFixture } from "@/test-support/subjectFixtures";

const STORE = "__flSaveConsentStore";

doubleNextRequest();
registerAuthDoubles({
  specifiers: {
    "@better-auth/mongo-adapter": memoryAdapterDouble(STORE),
  },
});

const store = memoryStore(STORE);

const HELD = new Map<string, LookupFixture>();

const einwilligungWrites: { path: string; body: unknown }[] = [];

serveBackend(({ path: endpoint, body }) => {
  // Under the base path the client sends it on, as the cases spell every path they compare.
  const path = `/api${endpoint}`;
  if (path.endsWith("/einwilligung")) {
    einwilligungWrites.push({ path, body });
    return {};
  }

  const { email } = (body ?? {}) as { email?: string };
  const fixture = HELD.get(email ?? "") ?? { ...NO_RECORDS, seats: [SEAT], account: true };
  return answerAt(path, fixture);
});

// Imported here rather than at the top: `vi.doMock` reaches only the modules imported after it.
const { saveEinwilligung } = await import("./saveEinwilligung");
const { COPY } = await import("@/core/copy/shared");
const { auth } = await import("@/core/auth/library");

beforeEach(() => {
  store.passkey.length = 0;
  store.verification.length = 0;
  einwilligungWrites.length = 0;
  HELD.clear();
});

/** Answers every guard below as one request would: the cookie they read off `headers()`. */
function arriveAs(cookie: string): void {
  arriveWith({ ...ORIGIN, cookie });
}

const RECORD = "64b000000000000000000003";
const BOXES: readonly Readonly<Record<string, string>>[] = [
  { kind: "spieler", text_version: SPIELER_TEXT_VERSION, drawn: "website_name,website_media", website_name: "on", instagram_name: "on" },
  { kind: "registrierung", registrierung_id: RECORD, text_version: SPIELER_TEXT_VERSION, drawn: "website_media" },
  { kind: "schiedsrichter", schiedsrichter_id: RECORD, text_version: SCHIEDSRICHTER_TEXT_VERSION, drawn: "", website_media: "on" },
  { kind: "seat", team_id: RECORD, saison_id: "2026", text_version: SEAT_TEXT_VERSION, drawn: "", whatsapp: "on" },
  { kind: "bewerbung", bewerbung_id: RECORD, text_version: SEAT_TEXT_VERSION, drawn: "whatsapp" },
];

function postedBy(box: Readonly<Record<string, string>>, holder: string): FormData {
  return posted({ ...box, holder });
}

// Each a loss nobody would see: a consent saved past a list's page or under words the person was not shown, or a kind's
// save that never reaches its write.
describe("Deine Einträge's consent saves, behind the account's guard", () => {
  // The one case running every kind's save: a kind's branch dropped from the save fails no other check.
  it("takes every kind's consent save, posted from an administrator's passkey session", async () => {
    const email = "verwalterin-einwilligung@example.org";
    HELD.set(email, { ...NO_RECORDS, admin_tier: "administration", granted_since: "2026-01-01T00:00:00Z", account: false });
    const byPasskey = await sessionByCode(auth, store, email);
    madeByPasskey(store, byPasskey.row);
    arriveAs(byPasskey.cookie);

    for (const box of BOXES) {
      expect(await saveEinwilligung(postedBy(box, email)), `the ${String(box.kind)} box`).toStrictEqual({ ok: true, value: undefined });
    }
    expect(einwilligungWrites).toHaveLength(BOXES.length);
  });

  /* A tab drawn for one account, the browser signed in as another since: the save would run as the second account and
     report success on the first one's page. */
  it("refuses a box posted from a page drawn for another address, saving nothing", async () => {
    const { cookie } = await sessionByCode(auth, store, "jetzt-angemeldet@example.org");
    arriveAs(cookie);
    const [pupil] = BOXES;
    assert.ok(pupil !== undefined);

    expect(await saveEinwilligung(postedBy(pupil, "frueher-angemeldet@example.org"))).toStrictEqual({
      ok: false,
      reason: COPY.shared.failure.signInExpired,
    });
    expect(einwilligungWrites, "the stale page saved the signed-in account's consents").toStrictEqual([]);
  });

  /* The harm: a page drawn before a withdrawal in another tab gives the consent back, its box still ticked, though the
     person moved another box. */
  it("sends the boxes the person moved and leaves every other unanswered", async () => {
    const email = "eigene-einwilligung@example.org";
    arriveAs((await sessionByCode(auth, store, email)).cookie);
    const [pupil] = BOXES;
    assert.ok(pupil !== undefined);

    expect(await saveEinwilligung(postedBy(pupil, email))).toStrictEqual({ ok: true, value: undefined });
    expect(einwilligungWrites.map(({ body }) => body)).toStrictEqual([
      { website_name: null, website_media: false, instagram_name: true, instagram_media: null, text_version: SPIELER_TEXT_VERSION },
    ]);
  });

  /* A label is the page's own, drawn under the words it shows: one a deploy replaced since names words the person was
     not shown, so it reaches no write. */
  it("answers a box posting a replaced label as a stale page, sending nothing", async () => {
    const email = "alte-seite@example.org";
    arriveAs((await sessionByCode(auth, store, email)).cookie);
    const [pupil] = BOXES;
    assert.ok(pupil !== undefined);

    const replaced = postedBy({ ...pupil, text_version: "2026-01-name-kader-0" }, email);
    expect(await saveEinwilligung(replaced)).toStrictEqual({ ok: false, reason: COPY.shared.failure.stale });
    expect(einwilligungWrites, "a replaced label reached the backend").toStrictEqual([]);
  });
});
