import { describe, expect, it } from "vitest";

import { splitByErgebnis, stagesOf } from "./stages";

const spiel = { date: "2026-12-05", time: "10:00", ergebnis: null, sonderereignis: null } as const;

const TODAY = spiel.date;

// The harm: a match called off in the running matchday, or one of yesterday whose result is not entered yet, is
// announced as still to come, which only a matchday holding such a match shows.
describe("the running matchday's two sides", () => {
  it("list a match that gets no result behind the latest results, and an abandoned one without a result as still to come", () => {
    const { last, next } = splitByErgebnis(
      [
        { ...spiel, spiel_nr: 1, ergebnis: "2:1" },
        { ...spiel, spiel_nr: 2, sonderereignis: "ausgefallen" },
        { ...spiel, spiel_nr: 3, sonderereignis: "annulliert" },
        { ...spiel, spiel_nr: 4, sonderereignis: "abgebrochen" },
        { ...spiel, spiel_nr: 5 },
        { ...spiel, spiel_nr: 6, ergebnis: "0:0" },
      ],
      TODAY,
    );

    expect(last.map(({ spiel_nr: nr }) => nr)).toStrictEqual([6, 1, 3, 2]);
    expect(next.map(({ spiel_nr: nr }) => nr)).toStrictEqual([4, 5]);
  });

  it("list a match without a result among the last once its day has passed, and one undated or of today among the next", () => {
    const { last, next } = splitByErgebnis(
      [
        { ...spiel, spiel_nr: 1, date: "2026-12-04" },
        { ...spiel, spiel_nr: 2, date: null, time: null },
        { ...spiel, spiel_nr: 3 },
        { ...spiel, spiel_nr: 4, date: "2026-12-03", ergebnis: "1:0" },
      ],
      TODAY,
    );

    expect(last.map(({ spiel_nr: nr }) => nr)).toStrictEqual([4, 1]);
    expect(next.map(({ spiel_nr: nr }) => nr)).toStrictEqual([3, 2]);
  });
});

// The harm: a season whose draw was taken back shows its Spielplan as standing, which links to an empty page.
it("the line of a running season without a draw holds the Spielplan as still to come and the registration as past", () => {
  const stages = stagesOf({
    bewerbung: null,
    drawn_on: null,
    registrierung_ends_on: "2027-03-01",
    starts_at: "2027-03-14T23:00:00Z",
    opening_spiel: null,
    spieltage: [],
    now: { stage: "spieltag", running: false },
    podium: null,
  });

  expect(stages.map(({ id, state }) => [id, state])).toStrictEqual([
    ["bewerbung", "done"],
    ["teams", "done"],
    ["spielplan", "coming"],
    ["registrierung", "done"],
    ["gruppenphase", "coming"],
    ["ko-runde", "coming"],
  ]);
});
