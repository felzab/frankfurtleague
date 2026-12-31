import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { SERVER_COPY } from "@/core/serverCopy";
import { austrittChip } from "@/features/teams/team";
import { side, SPIEL } from "@/test-support/spielFixtures";

import { flatSpielRowOf, headOf, outcomeFor, schiedsrichterOf, sonderereignisCalloutOf, spielRowOf, ticketsOf, whenOf } from "./blocks";
import { scoreOutcome } from "./ergebnis";

import type { Pair } from "@/core/format";
import type { FLSonderereignis, FLSpielJoined } from "@/core/generated/client/types";

const GOETHE = "0".repeat(24);
const HELMHOLTZ = "1".repeat(24);

/** A group match between Goethe and Helmholtz, with the goals and the event a case gives it. */
const spiel = (tore: readonly [number, number] | null, sonderereignis: FLSonderereignis | null = null): FLSpielJoined => ({
  ...SPIEL,
  date: "2027-03-13",
  time: "14:00",
  ergebnis: tore === null ? null : `${String(tore[0])}:${String(tore[1])}`,
  sonderereignis,
  team1: side(GOETHE, "Goethe", { tore: tore?.[0] ?? null }),
  team2: side(HELMHOLTZ, "Helmholtz", { tore: tore?.[1] ?? null }),
});

describe("how a match went for one of its clubs", () => {
  // The club page colours each match's point by it: a side read backwards would paint a loss in the win's green
  // with the score beside it the only line saying otherwise, and nothing failing.
  it("reads the goals from the club's own side, whichever the fixture lists first", () => {
    expect([outcomeFor(spiel([2, 1]), GOETHE), outcomeFor(spiel([2, 1]), HELMHOLTZ)]).toStrictEqual(["won", "lost"]);
    expect([outcomeFor(spiel([0, 3]), GOETHE), outcomeFor(spiel([0, 3]), HELMHOLTZ)]).toStrictEqual(["lost", "won"]);
    expect(outcomeFor(spiel([1, 1]), HELMHOLTZ)).toBe("drawn");
  });

  it("goes by the shoot-out in a knockout match alone", () => {
    const shootOut = { ...spiel([1, 1]), elfmeterschiessen: { team1: 4, team2: 5 } };
    expect(outcomeFor(shootOut, GOETHE)).toBe("drawn");
    expect(outcomeFor({ ...shootOut, saison_phase: "viertelfinale" }, GOETHE)).toBe("lost");
    expect(outcomeFor({ ...shootOut, saison_phase: "viertelfinale" }, HELMHOLTZ)).toBe("won");
  });
});

describe("the outcome under a typed score", () => {
  // The harm: „Helmholtz gewinnt 0:1“, which makes the person entering the score doubt the boxes it confirms.
  it("names the winner's goals first, whichever side won, a shoot-out's included", () => {
    const names = [{ record: "Goethe" }, { record: "Helmholtz" }] as const;
    const { wins, score } = COPY.spielplan;
    const textOf = (...[tore, added]: [Pair, Pair | null]) => scoreOutcome(tore, added, names).text;
    expect(textOf({ team1: 2, team2: 1 }, null)).toBe(wins(names[0], score({ team1: 2, team2: 1 }, null)));
    expect(textOf({ team1: 0, team2: 1 }, null)).toBe(wins(names[1], score({ team1: 1, team2: 0 }, null)));
    expect(textOf({ team1: 1, team2: 1 }, { team1: 3, team2: 4 })).toBe(wins(names[1], score({ team1: 1, team2: 1 }, { team1: 4, team2: 3 })));
  });
});

describe("a match as a row", () => {
  // Each of the three sources: a winner's slot worded as a loser's names the other club of that match.
  it("names a side the draw has not settled by its source, short in the plaque", () => {
    const row = spielRowOf({
      ...spiel(null),
      team1: null,
      team2: null,
      team1_quelle: { type: "gruppe", gruppe: "A", platz: 1 },
      team2_quelle: { type: "spiel", spiel_nr: 25, ausgang: "verlierer" },
    });
    const winners = spielRowOf({ ...spiel(null), team1: null, team1_quelle: { type: "spiel", spiel_nr: 26, ausgang: "sieger" } });
    const { quelle } = COPY.spielplan;
    expect(row.team1).toStrictEqual({ name: quelle.gruppe("A", 1), plaque: { quelle: quelle.gruppeShort("A", 1) } });
    expect(row.team2).toStrictEqual({ name: quelle.verlierer(25), plaque: { quelle: quelle.verliererShort(25) } });
    expect(winners.team1).toStrictEqual({ name: quelle.sieger(26), plaque: { quelle: quelle.siegerShort(26) } });
  });

  // The read serves the exit only on a match from its day on; a mark read from the wrong type would publish a
  // disqualified school as having withdrawn, and a lost one would list its cancelled matches as due, nothing failing.
  it("marks a side whose club has left by how it left, in a list's row and in the match's head", () => {
    const exited = "disqualifikation" as const;
    const left = {
      ...spiel(null),
      team2: side(HELMHOLTZ, "Helmholtz", { exited }),
    };
    const spieltag = { spieltag_position: 1, count_spieltage_in_phase: 3 };
    const head = headOf(left, spieltag, { team1: null, team2: null });
    const row = spielRowOf(left);
    expect([row.team1.chip, row.team2.chip, head.team1.chip, head.team2.chip]).toStrictEqual([
      undefined,
      austrittChip("disqualifikation"),
      undefined,
      austrittChip("disqualifikation"),
    ]);
  });

  // The harm: a visitor plans for a day the clubs were asked about and have not both agreed to, which reads as firm.
  it("marks a date the clubs have not both confirmed, and none they confirmed or were never asked about", () => {
    const chipOf = (ansetzung_confirmed: boolean | null, sonderereignis: FLSonderereignis | null = null) =>
      spielRowOf({ ...spiel(null, sonderereignis), ansetzung_confirmed }).chip?.label;
    const { provisional, sonderereignis } = COPY.spielplan;
    expect([chipOf(false), chipOf(true), chipOf(null)]).toStrictEqual([provisional, undefined, undefined]);
    expect(chipOf(false, "ausgefallen")).toBe(sonderereignis.ausgefallen);
    expect(spielRowOf({ ...spiel([2, 1]), ansetzung_confirmed: false }).chip).toBeUndefined();
  });

  // The harm: the match opened from its row reads as firm where the row says that its date is not.
  it("marks the head of a match whose date is not agreed as its row, and none once it was played", () => {
    const spieltag = { spieltag_position: 1, count_spieltage_in_phase: 3 };
    const headChipOf = (tore: readonly [number, number] | null) =>
      headOf({ ...spiel(tore), ansetzung_confirmed: false }, spieltag, { team1: null, team2: null }).chip?.label;
    expect([headChipOf(null), headChipOf([2, 1])]).toStrictEqual([COPY.spielplan.provisional, undefined]);
  });

  // No head stands over a flat list's rows, so a semi-final whose round went unnamed reads as a group match, and the
  // third-place match named as the final misleads with nothing failing.
  it("names a knockout match's round before its date in a flat list, the third-place match by its own name", () => {
    const when = whenOf(spiel(null));
    const { labelled, platz3 } = SERVER_COPY.saison;
    expect(flatSpielRowOf(spiel(null)).when).toBe(when);
    expect(flatSpielRowOf({ ...spiel(null), saison_phase: "halbfinale" }).when).toBe(labelled(COPY.shared.phase.halbfinale, when));
    expect(flatSpielRowOf({ ...spiel(null), saison_phase: "finale" }).when).toBe(labelled(COPY.shared.phase.finale, when));
    expect(flatSpielRowOf({ ...spiel(null), saison_phase: "finale", for_third_place: true }).when).toBe(labelled(platz3, when));
  });
});

describe("what befell a match", () => {
  // Read backwards, the pop-up and the match page would publish that the wrong school failed to turn up.
  it("names the side that did not turn up", () => {
    const { sonderereignis } = COPY.spielplan;
    expect(sonderereignisCalloutOf(spiel([0, 3], "nichtantreten_team1"))).toStrictEqual({
      title: sonderereignis.nichtantreten({ record: "Goethe" }),
    });
    expect(sonderereignisCalloutOf(spiel([3, 0], "nichtantreten_team2"))).toStrictEqual({
      title: sonderereignis.nichtantreten({ record: "Helmholtz" }),
    });
  });

  // The strike alone says which school stayed away on every public list: read backwards it names the wrong school
  // with nothing failing.
  it("strikes the side that did not turn up in a list's row and in the match's head", () => {
    const first = spielRowOf(spiel([0, 3], "nichtantreten_team1"));
    const second = spielRowOf(spiel([3, 0], "nichtantreten_team2"));
    expect(first.absent).toBe("team1");
    expect(second.absent).toBe("team2");
    const standings = { team1: null, team2: null };
    const spieltag = { spieltag_position: 1, count_spieltage_in_phase: 3 };
    expect(headOf(spiel([3, 0], "nichtantreten_team2"), spieltag, standings).absent).toBe("team2");
    expect(headOf(spiel([3, 1]), spieltag, standings).absent).toBeUndefined();
  });

  // Read backwards, the match page would publish that the league counts the match for the school it declared it lost for.
  it("names the side a match the league declared lost counts for", () => {
    const { sonderereignis } = COPY.spielplan;
    expect(sonderereignisCalloutOf(spiel([0, 3], "spielverlust_team1"))).toStrictEqual({
      title: sonderereignis.spielverlust,
      text: sonderereignis.consequence.nichtantreten({ record: "Helmholtz" }),
    });
    expect(sonderereignisCalloutOf(spiel([3, 0], "spielverlust_team2"))).toStrictEqual({
      title: sonderereignis.spielverlust,
      text: sonderereignis.consequence.nichtantreten({ record: "Goethe" }),
    });
  });

  // Muted or struck, every public list would say a match both schools played was not played, or not turned up to.
  it("keeps a match the league declared lost unmuted and unstruck, its chip beside it", () => {
    const row = spielRowOf(spiel([3, 0], "spielverlust_team2"));
    expect([row.muted, row.absent, row.chip?.label]).toStrictEqual([undefined, undefined, COPY.spielplan.sonderereignis.spielverlust]);
  });
});

describe("who referees a match", () => {
  // The harm: a played match whose referee was erased, or one who withheld their name, reading as no referee booked.
  it("reads a served booking without a name as „anonym“ and no booking as a dash", () => {
    expect(schiedsrichterOf({ schiedsrichter: { name: "Ada K." } })).toStrictEqual({ record: "Ada K." });
    expect(schiedsrichterOf({ schiedsrichter: { name: null } })).toBe(COPY.shared.anonymous);
    expect(schiedsrichterOf({ schiedsrichter: null })).toBe(COPY.shared.noValue);
  });
});

// The harm: the button leading to a ticket for a match the page above it says is off, until StubPunch hears of it.
it("says nothing of tickets once a match is called off", () => {
  const open = { kind: "open", link: "https://tickets.example.org/events/1" } as const;
  expect(ticketsOf(spiel(null), open).link).toBe(open.link);
  expect(ticketsOf(spiel(null, "ausgefallen"), open)).toStrictEqual({ link: null, facts: [] });
});
