import { COPY } from "@/core/copy/shared";
import { FLAufstellungFormation, FLSpielerPosition } from "@/core/generated/client/types";

import type { FLAufstellungPhase, FLAufstellungStartersMax } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";
import type { PitchLines } from "@/kit/Pitch";

/** How many of a line-up start at the most, which is also how many regular players leave no place for a nominee. */
export const STARTERS_MAX = 11 satisfies FLAufstellungStartersMax;

export const AUFSTELLUNG_CHIP = {
  open: undefined,
  overdue: { tone: "danger", label: COPY.aufstellung.overdue },
  locked: { tone: "neutral", label: COPY.aufstellung.locked },
} as const satisfies Record<FLAufstellungPhase, ChipProps | undefined>;

/** A formation's lines on the pitch from its name, the keeper's first: „4-4-2“ is four, four and two before him. */
export function linesOf(formation: FLAufstellungFormation): PitchLines | null {
  if (formation === FLAufstellungFormation.ohne) return null;
  // Three lines by type, so a served formation of four, such as „4-2-3-1“, fails the type check rather than drop one.
  const drawn: `${number}-${number}-${number}` = formation;
  const [defence = 0, midfield = 0, attack = 0] = drawn.split("-").map(Number);
  return [1, defence, midfield, attack];
}

/**
 * The pitch's lines by the squad's positions, which a pupil's own `position` matches: every formation holds three
 * outfield lines, so the keeper's is „Tor“, and the others from the back „Abwehr“, „Mittelfeld“ and „Angriff“.
 */
export const LINE_NAMES = [
  { record: FLSpielerPosition.Tor },
  { record: FLSpielerPosition.Abwehr },
  { record: FLSpielerPosition.Mittelfeld },
  { record: FLSpielerPosition.Angriff },
] as const;
