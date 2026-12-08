import { beforeEach, describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

import { UNKNOWN_SPIELER } from "./berichtValues";

import type { FLSpielberichtPayload, FLSpielberichtSchiedsrichterResponse } from "@/core/generated/client/types";

const SPIEL_ID = "64b000000000000000000001";
const MIA = "64b00000000000000000000a";
const LENA = "64b00000000000000000000b";
const NOAH = "64b00000000000000000000c";

const pupil = (spieler_id: string, nummer: string, first_name: string) => ({ spieler_id, nummer, first_name, last_name: "Muster" });

/** A played group fixture whose report names one goal and one card. */
const READ: FLSpielberichtSchiedsrichterResponse = {
  spiel: {
    spiel_id: SPIEL_ID,
    saison_id: "2027",
    saison_phase: "gruppenphase",
    date: "2026-10-27",
    time: "15:00:00",
    team1: { team_id: "64b000000000000000000002", name: "Ahorn", shorthand: "AHO" },
    team2: { team_id: "64b000000000000000000003", name: "Kastanie", shorthand: "KAS" },
    spielort: null,
    sonderereignis: null,
  },
  kader: { team1: [pupil(MIA, "9", "Mia"), pupil(NOAH, "10", "Noah")], team2: [pupil(LENA, "7", "Lena")] },
  named: [],
  bericht: {
    ergebnis_vorschlag: { team1_tore: 1, team2_tore: 0, elfmeterschiessen: null, sonderereignis: null },
    scorers: [{ side: "team1", spieler_id: MIA, minute: "12", eigentor: false }],
    cards: [{ side: "team2", spieler_id: LENA, minute: "40", colour: "gelb" }],
    remarks: "Pünktlich",
    sides: { team1: "64b000000000000000000002", team2: "64b000000000000000000003" },
    submitted_at: "2026-10-27T17:00:00Z",
    adopted: false,
  },
  sides_changed: [],
  completed: false,
  reportable: true,
  elfmeterschiessen_in_gruppenphase: false,
  version: 3,
};

const state = { read: READ };

const backend = serveBackend(({ method, path }) => {
  if (path !== `/spielberichte/spiele/${SPIEL_ID}`) return undefined;
  if (method === "GET") return state.read;
  return method === "PUT" ? { version: 4 } : undefined;
});
signedInRequest({ email: "pia@example.org", records: { schiedsrichter: [{ schiedsrichter_id: "64b0000000000000000000aa" }] } });

const { saveBericht } = await import("./saveBericht");

beforeEach(() => {
  state.read = READ;
});

const writes = () => backend.sent.filter(({ method }) => method !== "GET");

const sentPayload = () => writes()[0]?.body as FLSpielberichtPayload | undefined;

// The harm: a report written onto another match than the one the form showed, which nobody would notice there.
describe("the report's save", () => {
  it("reads and writes the match the form names, on the version it read", async () => {
    const answer = await saveBericht({ id: SPIEL_ID, version: 3, changes: { remarks: "Zehn Minuten zu spät" } });

    expect(answer).toStrictEqual({ ok: true, value: 4 });
    expect(backend.sent.map(({ method, path }) => [method, path])).toStrictEqual([
      ["GET", `/spielberichte/spiele/${SPIEL_ID}`],
      ["PUT", `/spielberichte/spiele/${SPIEL_ID}`],
    ]);
    expect(sentPayload()?.version).toBe(3);
  });
});

// The harm: the page shows the league's no-show while the save stores „Keines“, and the match editor then offers that
// report's 0:0 over the no-show, which nothing on the referee's page showed them.
describe("a first report opened at the league's no-show", () => {
  it("sends the no-show with the report, though the referee saved the form untouched", async () => {
    state.read = { ...READ, spiel: { ...READ.spiel, sonderereignis: "nichtantreten_team2" }, bericht: null, version: null };
    await saveBericht({ id: SPIEL_ID, version: null, changes: {} });

    expect(sentPayload()?.bericht.ergebnis_vorschlag.sonderereignis).toBe("nichtantreten_team2");
  });
});

// The harm: a goal or a card credited to another side or another pupil than its row shows, which the write takes as
// given and the administrator then adopts.
describe("each row the save sends", () => {
  it("carries its own side and player, and the rows it left as they stand", async () => {
    await saveBericht({
      id: SPIEL_ID,
      version: 3,
      changes: {
        scorers: [
          { side: "team1", spieler_id: NOAH, minute: "45+1", eigentor: false },
          { side: "team2", spieler_id: LENA, minute: "58", eigentor: true },
        ],
      },
    });

    expect(sentPayload()?.bericht.scorers).toStrictEqual([
      { side: "team1", spieler_id: NOAH, minute: "45+1", eigentor: false },
      { side: "team2", spieler_id: LENA, minute: "58", eigentor: true },
    ]);
    expect(sentPayload()?.bericht.cards).toStrictEqual([{ side: "team2", spieler_id: LENA, minute: "40", colour: "gelb" }]);
  });

  it("sends no row whose player is not chosen, saying so on that row's box", async () => {
    const answer = await saveBericht({
      id: SPIEL_ID,
      version: 3,
      changes: { cards: [{ side: "team1", spieler_id: null, minute: "63", colour: "rot" }] },
    });

    expect(answer).toStrictEqual({ ok: false, fieldErrors: { "changes.cards.0.spieler_id": COPY.shared.field.required } });
    expect(writes()).toHaveLength(0);
  });

  it("sends no stored row whose pupil left with the club its side no longer fields, though the form left it unchanged", async () => {
    state.read = {
      ...READ,
      // Team 1 now fields another club, whose squad Mia is not in.
      kader: { ...READ.kader, team1: [pupil(NOAH, "10", "Noah")] },
      sides_changed: ["team1"],
    };
    const answer = await saveBericht({ id: SPIEL_ID, version: 3, changes: { remarks: "Nachgetragen" } });

    expect(answer).toStrictEqual({
      ok: false,
      fieldErrors: { "changes.scorers.0.spieler_id": COPY.shared.field.required },
      kinds: { "changes.scorers.0.spieler_id": "required" },
    });
    expect(writes()).toHaveLength(0);
  });
});

// The harm: a goal sent without its player is missing from that player's count, which nobody sees; refused where an erasure
// took the player, the referee could never correct that report again.
describe("a goal naming nobody", () => {
  const MIAS = { side: "team1", spieler_id: MIA, minute: "12", eigentor: false } as const;
  const nameless = (minute: string) => ({ side: "team2", spieler_id: UNKNOWN_SPIELER, minute, eigentor: false }) as const;

  it("is refused on its player's box where the report stored none, an own goal too", async () => {
    const answer = await saveBericht({
      id: SPIEL_ID,
      version: 3,
      changes: { scorers: [MIAS, nameless("77"), { ...nameless("80"), eigentor: true }] },
    });

    expect(answer).toStrictEqual({
      ok: false,
      fieldErrors: {
        "changes.scorers.1.spieler_id": COPY.shared.field.required,
        "changes.scorers.2.spieler_id": COPY.shared.field.required,
      },
      kinds: { "changes.scorers.1.spieler_id": "required", "changes.scorers.2.spieler_id": "required" },
    });
    expect(writes()).toHaveLength(0);
  });

  it("is sent as the null player where the report stored it so, whether or not the goals changed", async () => {
    const { bericht } = READ;
    if (bericht === null) throw new Error("the read holds no report");
    const stored = { side: "team2", spieler_id: null, minute: "77", eigentor: false } as const;
    state.read = { ...READ, bericht: { ...bericht, scorers: [...bericht.scorers, stored] } };

    await saveBericht({ id: SPIEL_ID, version: 3, changes: { remarks: "Nachgetragen" } });
    await saveBericht({ id: SPIEL_ID, version: 3, changes: { scorers: [{ ...MIAS, minute: "13" }, nameless("77")] } });

    expect(writes().map(({ body }) => (body as FLSpielberichtPayload).bericht.scorers)).toStrictEqual([
      [MIAS, stored],
      [{ ...MIAS, minute: "13" }, stored],
    ]);
  });
});

// The harm: a shoot-out sent with one figure, or a level group match's left out where its season needs it, which the
// write refuses, the boxes left unmarked.
describe("a shoot-out the save sends", () => {
  it("is refused on the figure left blank once the other is typed, where the match takes one", async () => {
    // A final with no report yet, so level: no goal on either side.
    state.read = { ...READ, spiel: { ...READ.spiel, saison_phase: "finale" }, bericht: null };
    const answer = await saveBericht({ id: SPIEL_ID, version: 3, changes: { elfmeterschiessen1: "4", elfmeterschiessen2: "" } });

    expect(answer).toStrictEqual({
      ok: false,
      fieldErrors: { "changes.elfmeterschiessen2": COPY.shared.field.required },
      kinds: { "changes.elfmeterschiessen2": "required" },
    });
    expect(writes()).toHaveLength(0);
  });

  it("is asked for whole on a level group match where its season plays one, an abandoned match's excepted", async () => {
    state.read = { ...READ, bericht: null, elfmeterschiessen_in_gruppenphase: true };

    const required = COPY.shared.field.required;
    expect(await saveBericht({ id: SPIEL_ID, version: 3, changes: {} })).toStrictEqual({
      ok: false,
      fieldErrors: { "changes.elfmeterschiessen1": required, "changes.elfmeterschiessen2": required },
      kinds: { "changes.elfmeterschiessen1": "required", "changes.elfmeterschiessen2": "required" },
    });
    expect(writes()).toHaveLength(0);

    await saveBericht({ id: SPIEL_ID, version: 3, changes: { sonderereignis: "abgebrochen" } });
    expect(sentPayload()?.bericht.ergebnis_vorschlag).toStrictEqual({ sonderereignis: "abgebrochen", elfmeterschiessen: null });

    await saveBericht({ id: SPIEL_ID, version: 3, changes: { elfmeterschiessen1: "4", elfmeterschiessen2: "3" } });
    expect(writes()[1]?.body).toMatchObject({ bericht: { ergebnis_vorschlag: { elfmeterschiessen: { team1: 4, team2: 3 } } } });
  });
});
