import { AREA_COPY } from "@/core/copy/area";

import type { FLSpielerSaisonSelfSpiel } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";

/** The pupil's place in the line-up, none where something befell the match, whose row brings that event's own chip. */
export function spielChipOf({ sonderereignis, starts }: Pick<FLSpielerSaisonSelfSpiel, "sonderereignis" | "starts">): ChipProps | undefined {
  if (sonderereignis !== null || starts === null) return undefined;
  return starts
    ? { tone: "success", label: AREA_COPY.spieler.aufstellungPlace.starts }
    : { tone: "neutral", label: AREA_COPY.spieler.aufstellungPlace.bench };
}
