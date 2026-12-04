import { describe, expect, it } from "vitest";

import { adoptsBerichtOf } from "./spielValues";

import type { ErgebnisVorschlag, SpielValues } from "./spielValues";

const STORED: SpielValues = {
  team1: "64b000000000000000000003",
  team2: "64b000000000000000000004",
  date: null,
  time: null,
  spielort: null,
  mietpreis: "",
  schiedsrichter: null,
  payment: "",
  hasErgebnis: false,
  tore1: "",
  tore2: "",
  elfmeterschiessen1: "",
  elfmeterschiessen2: "",
  sonderereignis: "",
  note: "",
};

/** The referee's report proposing 3:1, at its second version. */
const ERGEBNIS_VORSCHLAG: ErgebnisVorschlag = { version: 2, values: { sonderereignis: "", hasErgebnis: true, tore1: "3", tore2: "1" } };

const ADOPTED = { ...STORED, hasErgebnis: true, tore1: "3", tore2: "1" };

// The harm: a report stamped adopted with a result other than the one stored, so the Übersicht drops a report
// nobody took over, and nothing on the screen says so.
describe("the report a match save stamps adopted", () => {
  it("is none where a goal changed after „Übernehmen“", () => {
    expect(adoptsBerichtOf(ERGEBNIS_VORSCHLAG, true, { ...ADOPTED, tore2: "2" })).toBeNull();
  });

  it("is none where the result matches the proposal but „Übernehmen“ was never pressed", () => {
    expect(adoptsBerichtOf(ERGEBNIS_VORSCHLAG, false, ADOPTED)).toBeNull();
  });
});
