import { describe, expect, it } from "vitest";

import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";

import { spielChipOf } from "./spielChip";

const CONFIRMED = { sonderereignis: null, starts: null, ansetzung_confirmed: true, ergebnis: null } as const;

describe("the chip on a pupil's match card", () => {
  it("leaves a match something befell to that event's own chip, whatever the line-up says", () => {
    expect(spielChipOf({ ...CONFIRMED, sonderereignis: "ausgefallen", starts: true }, false)).toBe(undefined);
  });

  it.each([
    [true, AREA_COPY.spieler.aufstellungPlace.starts],
    [false, AREA_COPY.spieler.aufstellungPlace.bench],
  ])("names the pupil's place where the line-up names them (starts %s), over an unconfirmed date", (starts, label) => {
    expect(spielChipOf({ ...CONFIRMED, starts, ansetzung_confirmed: false }, false)?.label).toBe(label);
  });

  // Their place is all that says why a played match of their old club is listed for a pupil taken out since.
  it("keeps a deregistered pupil's place on a match played and drops it on one still to come", () => {
    expect(spielChipOf({ ...CONFIRMED, starts: true, ergebnis: "2:1" }, true)?.label).toBe(AREA_COPY.spieler.aufstellungPlace.starts);
    expect(spielChipOf({ ...CONFIRMED, starts: false, ergebnis: "0:0" }, true)?.label).toBe(AREA_COPY.spieler.aufstellungPlace.bench);
    expect(spielChipOf({ ...CONFIRMED, starts: true }, true)).toBe(undefined);
  });

  it("says „Vorläufig“ for an unconfirmed date the line-up leaves the pupil out of", () => {
    expect(spielChipOf({ ...CONFIRMED, ansetzung_confirmed: false }, false)?.label).toBe(COPY.spielplan.provisional);
    expect(spielChipOf(CONFIRMED, false)).toBe(undefined);
  });
});
