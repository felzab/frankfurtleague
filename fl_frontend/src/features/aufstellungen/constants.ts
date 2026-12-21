import { COPY } from "@/core/copy/shared";

import type { FLAufstellungPhase, FLAufstellungStartersMax } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";

/** How many pupils start at the most, which is how many spots a line-up holds. */
export const STARTERS_MAX = 11 satisfies FLAufstellungStartersMax;

export const AUFSTELLUNG_CHIP = {
  open: undefined,
  overdue: { tone: "danger", label: COPY.aufstellung.overdue },
  locked: { tone: "neutral", label: COPY.aufstellung.locked },
} as const satisfies Record<FLAufstellungPhase, ChipProps | undefined>;
