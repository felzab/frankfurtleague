import { describe, expect, it } from "vitest";

import { admitsElfmeterschiessen } from "./ergebnis";

const LEVEL = { tore: 1 };

// The harm: a past season's drawn group match opening boxes whose figures the save drops, or a group match that needs
// its shoot-out offering no box to enter it in.
describe("whether a level match takes a shoot-out", () => {
  it.each([
    { saisonPhase: "gruppenphase", inGruppenphase: true, taken: true },
    { saisonPhase: "gruppenphase", inGruppenphase: false, taken: false },
    { saisonPhase: "halbfinale", inGruppenphase: true, taken: true },
    { saisonPhase: "halbfinale", inGruppenphase: false, taken: true },
  ] as const)("answers $taken in the $saisonPhase with the season's group flag $inGruppenphase", ({ saisonPhase, inGruppenphase, taken }) => {
    expect(admitsElfmeterschiessen(saisonPhase, inGruppenphase, LEVEL, LEVEL, null)).toBe(taken);
  });
});
