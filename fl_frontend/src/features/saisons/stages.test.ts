import { describe, expect, it } from "vitest";

import { splitByErgebnis } from "./stages";

const spiel = { date: "2026-12-05", time: "10:00", ergebnis: null, sonderereignis: null };

// The harm: a match called off in the running matchday is announced to visitors as one still to come, which only a
// matchday holding such a match shows.
describe("the running matchday's two sides", () => {
  it("keep a match that gets no result out of the ones still to come, and an abandoned one without a result in them", () => {
    const { last, next } = splitByErgebnis([
      { ...spiel, spiel_nr: 1, ergebnis: "2:1" },
      { ...spiel, spiel_nr: 2, sonderereignis: "ausgefallen" },
      { ...spiel, spiel_nr: 3, sonderereignis: "annulliert" },
      { ...spiel, spiel_nr: 4, sonderereignis: "abgebrochen" },
      { ...spiel, spiel_nr: 5 },
    ]);

    expect(last.map(({ spiel_nr: nr }) => nr)).toStrictEqual([3, 2, 1]);
    expect(next.map(({ spiel_nr: nr }) => nr)).toStrictEqual([4, 5]);
  });
});
