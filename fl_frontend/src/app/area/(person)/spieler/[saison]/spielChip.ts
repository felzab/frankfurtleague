import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";

import type { FLSpielerSaisonSelfSpiel } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";

/** No chip where something befell the match, since the match's row brings that event's own chip and it wins. */
export function spielChipOf(
  spiel: Pick<FLSpielerSaisonSelfSpiel, "sonderereignis" | "starts" | "ansetzung_confirmed">,
  deregistered: boolean,
): ChipProps | undefined {
  if (spiel.sonderereignis !== null) return undefined;
  if (!deregistered && spiel.starts === true) return { tone: "success", label: AREA_COPY.spieler.aufstellungPlace.starts };
  if (!deregistered && spiel.starts === false) return { tone: "neutral", label: AREA_COPY.spieler.aufstellungPlace.bench };
  return spiel.ansetzung_confirmed === false ? { tone: "warn", label: COPY.spielplan.provisional } : undefined;
}
