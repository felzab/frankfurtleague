import { COPY } from "@/core/copy/shared";
import { ACTIVE_CHIP, NOMINEE_CHIP } from "@/kit/stateChips";

import type { ChipProps } from "@/kit/Chip";

const WORDS = COPY.kader;

type Row = { inactive_since: string | null; freigegeben_at: string | null; is_nachnominiert: boolean; nummer_double: boolean };

/** Amber, as every state waiting on a press: the league's release, without which no line-up names the pupil. */
const NOT_RELEASED_CHIP: ChipProps = { tone: "warn", label: COPY.shared.state.notReleased };

/**
 * The one chip after a player's name where the row is out of the ordinary, „Ausgetragen“ before „Nicht freigegeben“
 * before „Nachnominiert“ before „Nummer doppelt“, and none for a regular row, since the pupil's own tile names no default.
 */
export function rowChip(row: Row): ChipProps | undefined {
  if (row.inactive_since !== null) return { tone: "neutral", label: WORDS.deregistered };
  if (row.freigegeben_at === null) return NOT_RELEASED_CHIP;
  if (row.is_nachnominiert) return NOMINEE_CHIP;
  return row.nummer_double ? { tone: "warn", label: WORDS.nummerDouble } : undefined;
}

/** The row's state: its one chip, „Aktiv“ for a regular row. */
export function rowState(row: Row): ChipProps {
  return rowChip(row) ?? ACTIVE_CHIP;
}
