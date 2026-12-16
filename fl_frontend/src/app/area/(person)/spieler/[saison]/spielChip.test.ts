import { describe, expect, it } from "vitest";

import { AREA_COPY } from "@/core/copy/area";

import { spielChipOf } from "./spielChip";

describe("the chip on a pupil's match card", () => {
  it("leaves a match something befell to that event's own chip, whatever the line-up says", () => {
    expect(spielChipOf({ sonderereignis: "ausgefallen", starts: true })).toBe(undefined);
  });

  it.each([
    [true, AREA_COPY.spieler.aufstellungPlace.starts],
    [false, AREA_COPY.spieler.aufstellungPlace.bench],
  ])("names the pupil's place where the line-up names them (starts %s)", (starts, label) => {
    expect(spielChipOf({ sonderereignis: null, starts })?.label).toBe(label);
  });
});
