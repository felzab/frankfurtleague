import { describe, expect, it } from "vitest";

import { counted, valuesOf } from "./berichtValues";

import type { FLSpielberichtSchiedsrichterResponse } from "@/core/generated/client/types";

// The harm: the form shows a score the write would not propose, and the referee saves a result they never read.
describe("the score counted from the goals entered", () => {
  it("credits a goal to its row's side and an own goal to the other side, as the write counts them", () => {
    expect(
      counted([
        { side: "team1", eigentor: false },
        { side: "team1", eigentor: false },
        { side: "team2", eigentor: false },
        // Scored by a pupil of team 2 into their own goal: a goal for team 1.
        { side: "team2", eigentor: true },
      ]),
    ).toStrictEqual({ team1: 3, team2: 1 });
  });
});

/** A played match with no report stored yet, which the league has since declared lost: it still owes its report. */
const DECLARED_LOST: Pick<FLSpielberichtSchiedsrichterResponse, "bericht" | "kader" | "sides_changed" | "spiel"> = {
  spiel: {
    spiel_id: "64b000000000000000000001",
    saison_id: "2027",
    saison_phase: "gruppenphase",
    date: "2026-10-27",
    time: "15:00:00",
    team1: { team_id: "64b000000000000000000002", name: "Birke", shorthand: "BIR" },
    team2: { team_id: "64b000000000000000000003", name: "Weide", shorthand: "WEI" },
    spielort: null,
    sonderereignis: "spielverlust_team2",
  },
  kader: { team1: [], team2: [] },
  bericht: null,
  sides_changed: [],
};

// The harm: the form opens at an event the report cannot state, which no choice of its select shows, and the save is refused.
describe("a first report on a match the league declared lost", () => {
  it("opens at no event, the select's empty entry", () => {
    expect(valuesOf(DECLARED_LOST).sonderereignis).toBe("");
  });
});
