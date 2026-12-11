import { beforeEach, describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

import type { FLPatchSaisonPayload, FLSaisonAdmin } from "@/core/generated/client/types";

/** A season with both windows and every rule set, so a save dropping one is seen. */
const STORED: FLSaisonAdmin = {
  id: "2027",
  start_date: "2027-03-06",
  end_date: "2027-07-03",
  rules: {
    win_points: 3,
    draw_points: 1,
    loss_points: 0,
    elfmeterschiessen_win_points: 2,
    tiebreak_order: "tordifferenz",
    number_of_gruppen: 4,
    teams_per_gruppe: 4,
    qualifiers_per_gruppe: 2,
    max_kader_size: 18,
    allowed_stufen: ["E1", "E2", "Q1"],
    forfeit_ergebnis: { sieger_tore: 3, verlierer_tore: 0 },
  },
  bewerbung: { open: true, start: "2027-01-10", end: "2027-02-07" },
  registrierung: { end: "2027-03-05", open: false },
  status: "future",
  begun: false,
  taken_place: false,
  decided: false,
  version: 3,
};

const state = { sent: [] as unknown[], saison: null as unknown };

// The backend answers the editor's read with the stored season and the write with its new version, so the save runs
// through the real guard, read, generated call and dispatch.
serveBackend(({ method, path, body }) => {
  if (method === "GET" && path === "/saisons/2027") return { saison: state.saison };
  if (method === "PATCH" && path === "/saisons/2027") {
    state.sent.push(body);
    return { version: 4 };
  }
  return undefined;
});
// An administrator's session, made by passkey, which the save's guard admits.
signedInRequest();

const { saveSaison } = await import("./saveSaison");

beforeEach(() => {
  state.sent = [];
  state.saison = STORED;
});

describe("the season editor's save", () => {
  /* The write replaces the season whole: a field the editor left alone and the save dropped would reset in silence. */
  it("sends its changes over every stored field, on the version it read, and answers the one the write stored", async () => {
    const answer = await saveSaison({ id: "2027", version: 3, changes: { "rules.number_of_gruppen": "2", registrierungPaused: false } });

    expect(answer).toEqual({ ok: true, value: 4 });
    expect(state.sent).toEqual([
      {
        start_date: "2027-03-06",
        end_date: "2027-07-03",
        rules: { ...STORED.rules, number_of_gruppen: 2 },
        bewerbung: { open: true, start: "2027-01-10", end: "2027-02-07" },
        registrierung: { end: "2027-03-05", open: true },
        version: 3,
      } satisfies FLPatchSaisonPayload,
    ]);
  });

  /* Points kept for a season switched to draws would go on sending its level group matches to a shoot-out. */
  it("sends the shoot-out's points as typed, and none once draws are allowed, whatever the hidden box holds", async () => {
    await saveSaison({ id: "2027", version: 3, changes: { "rules.elfmeterschiessen_win_points": "3" } });
    await saveSaison({ id: "2027", version: 3, changes: { unentschiedenAllowed: true, "rules.elfmeterschiessen_win_points": "3" } });

    expect(state.sent).toMatchObject([{ rules: { elfmeterschiessen_win_points: 3 } }, { rules: { elfmeterschiessen_win_points: null } }]);
  });

  /* An empty box saved as none would turn a season without draws back to one with draws, in silence. */
  it.each([
    ["cleared on a season without draws", STORED.rules, { "rules.elfmeterschiessen_win_points": "" }],
    ["left empty on a season switched from draws", { ...STORED.rules, elfmeterschiessen_win_points: null }, { unentschiedenAllowed: false }],
  ])("refuses the shoot-out's box %s, before the write", async (_case, rules, changes) => {
    state.saison = { ...STORED, rules };
    const answer = await saveSaison({ id: "2027", version: 3, changes });

    const box = "changes.rules.elfmeterschiessen_win_points";
    expect(answer).toStrictEqual({ ok: false, fieldErrors: { [box]: COPY.shared.field.required }, kinds: { [box]: "required" } });
    expect(state.sent).toEqual([]);
  });

  /* The write replaces the window whole: a pause dropped from it would open a form the league closed, in silence. */
  it("sets the application form's pause alone and keeps a stored one through a save that leaves it", async () => {
    await saveSaison({ id: "2027", version: 3, changes: { bewerbungPaused: true } });
    state.saison = { ...STORED, bewerbung: { open: false, start: "2027-01-10", end: "2027-02-07" } };
    await saveSaison({ id: "2027", version: 3, changes: { "rules.max_kader_size": "20" } });

    expect(state.sent).toMatchObject([
      { bewerbung: { open: false, start: "2027-01-10", end: "2027-02-07" }, registrierung: STORED.registrierung },
      { bewerbung: { open: false, start: "2027-01-10", end: "2027-02-07" } },
    ]);
  });

  /* A window with one day gone would be sent as no window, deleting the whole window under „Gespeichert“. */
  it.each(["bewerbung.start", "bewerbung.end"] as const)(
    "refuses an application window left without its %s, before the write",
    async (cleared) => {
      const answer = await saveSaison({ id: "2027", version: 3, changes: { [cleared]: null } });

      expect(answer).toStrictEqual({
        ok: false,
        fieldErrors: { [`changes.${cleared}`]: COPY.shared.field.required },
        kinds: { [`changes.${cleared}`]: "required" },
      });
      expect(state.sent).toEqual([]);
    },
  );
});
