import { describe, expect, it } from "vitest";

import { AREA_COPY } from "@/core/copy/area";

import { spielChipOf } from "./spielChip";

describe("the chip on a pupil's match card", () => {
  it("leaves a match something befell to that event's own chip, whatever the line-up says", () => {
    expect(spielChipOf({ sonderereignis: "ausgefallen", starts: true })).toBe(undefined);
  });

  it("names the bench of a pupil the line-up does not start, and nothing while none names them", () => {
    expect(spielChipOf({ sonderereignis: null, starts: false })?.label).toBe(AREA_COPY.spieler.aufstellungPlace.bench);
    expect(spielChipOf({ sonderereignis: null, starts: null })).toBeUndefined();
  });
});
