import { assert, beforeEach, describe, expect, it } from "vitest";

import { SCHIEDSRICHTER_TEXT_VERSIONS, SEAT_TEXT_VERSIONS, SPIELER_TEXT_VERSIONS } from "@/core/einwilligungWordings";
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
const EVIDENCE = "9f2c4b1e6a7d3f08c5e2b9a41d6f7c3e8b0a5d2f9c4e1b7a6d3f0c8e5b2a9d4f";

const labelled = ({ scope, media }: { scope: string; media: string }) => ({ "text_versions.scope": scope, "text_versions.media": media });

const BOXES: readonly Readonly<Record<string, string>>[] = [
  { kind: "spieler", "evidence_state.scope": EVIDENCE, ...labelled(SPIELER_TEXT_VERSIONS), scope: "kader_public", media: "on" },
  { kind: "registrierung", registrierung_id: RECORD, "evidence_state.media": EVIDENCE, ...labelled(SPIELER_TEXT_VERSIONS), scope: "internal" },
  { kind: "schiedsrichter", schiedsrichter_id: RECORD, ...labelled(SCHIEDSRICHTER_TEXT_VERSIONS), scope: "internal", media: "on" },
  { kind: "seat", team_id: RECORD, saison_id: "2026", "evidence_state.scope": EVIDENCE, ...labelled(SEAT_TEXT_VERSIONS), scope: "on" },
  { kind: "bewerbung", bewerbung_id: RECORD, "evidence_state.scope": EVIDENCE, ...labelled(SEAT_TEXT_VERSIONS) },
];

function postedBy(box: Readonly<Record<string, string>>, holder: string): FormData {
  return posted({ ...box, holder });
}

// Each a loss nobody would see: an administrator's consents changed from a session a mailbox made, a consent saved past
// a list's page or under words the person was not shown.
describe("Deine Einträge's consent saves, behind the account's guard", () => {
  /* Deine Einträge's saves are the account's: on the person lane alone, the mailbox's session would change the
     administrator's consents, the page alone refusing it. */
  it("refuses an administrator's session made by a mailed code alone every consent save, sending none", async () => {
    const email = "verwalterin-einwilligung@example.org";
    HELD.set(email, { ...NO_RECORDS, admin_tier: "administration", granted_since: "2026-01-01T00:00:00Z", account: false });
    const { cookie } = await sessionByCode(auth, store, email);
    arriveAs(cookie);

    for (const box of BOXES) {
      expect(await saveEinwilligung(postedBy(box, email)), `the ${String(box.kind)} box`).toStrictEqual({
        ok: false,
        reason: COPY.shared.failure.signInExpired,
      });
    }
    expect(einwilligungWrites, "the mailbox's session sent a consent save").toStrictEqual([]);
  });

  // The control the refusal above stands on: the same forms reach every write from the session the guard admits.
  it("takes every consent save the same administrator posts from their passkey session", async () => {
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
  it("refuses every box posted from a page drawn for another address, saving nothing", async () => {
    const { cookie } = await sessionByCode(auth, store, "jetzt-angemeldet@example.org");
    arriveAs(cookie);
    const holder = "frueher-angemeldet@example.org";

    for (const box of BOXES) {
      expect(await saveEinwilligung(postedBy(box, holder)), `the ${String(box.kind)} box`).toStrictEqual({
        ok: false,
        reason: COPY.shared.failure.signInExpired,
      });
    }
    expect(einwilligungWrites, "the stale page saved the signed-in account's consents").toStrictEqual([]);
  });

  /* A label is the page's own, drawn under the words it shows: one a deploy replaced since names words the person was
     not shown, so it reaches no write. */
  it("answers a box posting a replaced label as a stale page, sending nothing, and sends the current labels as posted", async () => {
    const email = "eigene-einwilligung@example.org";
    const { cookie } = await sessionByCode(auth, store, email);
    arriveAs(cookie);
    const [pupil] = BOXES;
    assert.ok(pupil !== undefined);

    const replaced = postedBy({ ...pupil, "text_versions.scope": "2026-01-name-kader-0" }, email);
    expect(await saveEinwilligung(replaced)).toStrictEqual({ ok: false, reason: COPY.shared.failure.stale });
    expect(einwilligungWrites, "a replaced label reached the backend").toStrictEqual([]);

    expect(await saveEinwilligung(postedBy(pupil, email))).toStrictEqual({ ok: true, value: undefined });
    expect(einwilligungWrites.map(({ body }) => body)).toStrictEqual([
      { scope: "kader_public", media: true, evidence_state: { scope: EVIDENCE, media: null }, text_versions: SPIELER_TEXT_VERSIONS },
    ]);
  });
});
