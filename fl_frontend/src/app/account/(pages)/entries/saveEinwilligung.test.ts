import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { SCHIEDSRICHTER_TEXT_VERSION, SEAT_TEXT_VERSION, SPIELER_TEXT_VERSION } from "@/core/einwilligungWordings";
import { ADMIN_EMAIL } from "@/test-support/authDoubles";
import { serveBackend } from "@/test-support/backend";
import { posted } from "@/test-support/posted";
import { signedInRequest } from "@/test-support/session";

const PUPIL = "lena@example.org";

const backend = serveBackend(({ method, path }) => (method === "PATCH" && path.endsWith("/einwilligung") ? {} : undefined));
const { arriveAs } = signedInRequest({ email: PUPIL });

const { saveEinwilligung } = await import("./saveEinwilligung");

const RECORD = "64b000000000000000000003";
const BOXES: readonly Readonly<Record<string, string>>[] = [
  { kind: "spieler", text_version: SPIELER_TEXT_VERSION, shown: "website_name,website_media", website_name: "on", instagram_name: "on" },
  { kind: "registrierung", registrierung_id: RECORD, text_version: SPIELER_TEXT_VERSION, shown: "website_media" },
  { kind: "schiedsrichter", schiedsrichter_id: RECORD, text_version: SCHIEDSRICHTER_TEXT_VERSION, shown: "", website_media: "on" },
  { kind: "seat", team_id: RECORD, saison_id: "2026", text_version: SEAT_TEXT_VERSION, shown: "", whatsapp: "on" },
  { kind: "bewerbung", bewerbung_id: RECORD, text_version: SEAT_TEXT_VERSION, shown: "whatsapp" },
];

/** The paths in the boxes' order, each kind's save under its own record. */
const PATHS = [
  "/spieler/self/einwilligung",
  `/registrierungen/${RECORD}/einwilligung`,
  `/schiedsrichter/${RECORD}/einwilligung`,
  `/teams/${RECORD}/saisons/2026/einwilligung`,
  `/bewerbungen/${RECORD}/einwilligung`,
];
const [PUPIL_BOX] = BOXES;

// Each a loss nobody would see: a consent saved for another account or under words the person was not shown, or a kind's
// save that never reaches its write.
describe("Deine Einträge's consent saves, behind the account's guard", () => {
  // The one case running every kind's save: a kind's branch dropped from the save, or sent to another kind's record, fails no
  // other check.
  it("takes every kind's consent save, posted from an administrator's passkey session", async () => {
    await arriveAs({ email: ADMIN_EMAIL, admin: true });

    for (const box of BOXES) {
      expect(await saveEinwilligung(posted({ ...box, holder: ADMIN_EMAIL })), `the ${String(box.kind)} box`).toStrictEqual({
        ok: true,
        value: undefined,
      });
    }
    expect(backend.sent.map(({ path }) => path)).toStrictEqual(PATHS);
  });

  /* A tab drawn for one account, the browser signed in as another since: the save would run as the second account and
     report success on the first one's page. */
  it("refuses a box posted from a page drawn for another address, saving nothing", async () => {
    expect(await saveEinwilligung(posted({ ...PUPIL_BOX, holder: "frueher-angemeldet@example.org" }))).toStrictEqual({
      ok: false,
      reason: COPY.shared.failure.signInExpired,
    });
    expect(backend.sent, "the stale page saved the signed-in account's consents").toStrictEqual([]);
  });

  /* The harm: a page behind the stored consents gives one back or keeps one its person took away, where the write is not
     told what the page showed. */
  it("sends the boxes the person moved, every other unanswered, and what the page showed", async () => {
    expect(await saveEinwilligung(posted({ ...PUPIL_BOX, holder: PUPIL }))).toStrictEqual({ ok: true, value: undefined });
    expect(backend.sent.map(({ body }) => body)).toStrictEqual([
      {
        website_name: null,
        website_media: false,
        instagram_name: true,
        instagram_media: null,
        shown: ["website_name", "website_media"],
        text_version: SPIELER_TEXT_VERSION,
      },
    ]);
  });

  /* A label is the page's own, drawn under the words it shows: one a deploy replaced since names words the person was
     not shown, so it reaches no write. */
  it("answers a box posting a replaced label as a stale page, sending nothing", async () => {
    const replaced = posted({ ...PUPIL_BOX, text_version: "2026-01-name-kader-0", holder: PUPIL });
    expect(await saveEinwilligung(replaced)).toStrictEqual({ ok: false, reason: COPY.shared.failure.stale });
    expect(backend.sent, "a replaced label reached the backend").toStrictEqual([]);
  });
});
