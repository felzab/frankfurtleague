import { COPY } from "@/core/copy/shared";
import { ACTIVE_CHIP, NOMINEE_CHIP } from "@/kit/stateChips";

import type { Words } from "@/core/copy";
import type { ChipProps } from "@/kit/Chip";

const WORDS = COPY.kader;

type Row = { inactive_since: string | null; released_on: string | null; is_nachnominiert: boolean; nummer_double: boolean };

/** Amber, as every state waiting on a press: the league's release, without which no line-up names the pupil. */
export const NOT_RELEASED_CHIP: ChipProps = { tone: "warn", label: COPY.shared.state.notReleased };

/** The one chip after a player's name where the row is out of the ordinary, none for a regular row, whose tile names no default. */
export function rowChip(row: Row): ChipProps | undefined {
  if (row.inactive_since !== null) return { tone: "neutral", label: WORDS.deregistered };
  // Before the release, since a team hands out its numbers while its whole squad still waits.
  if (row.nummer_double) return { tone: "warn", label: WORDS.nummerDouble };
  if (row.released_on === null) return NOT_RELEASED_CHIP;
  return row.is_nachnominiert ? NOMINEE_CHIP : undefined;
}

/** What a live row's one chip leaves unsaid, as its muted line: a missing release, and a late entry, who stands outside the squad's cap. */
export function rowNote(row: Row): Words | undefined {
  if (row.inactive_since !== null) return undefined;
  const chip = rowChip(row);
  const unsaid = [
    ...(row.released_on === null && chip !== NOT_RELEASED_CHIP ? [NOT_RELEASED_CHIP.label] : []),
    ...(row.is_nachnominiert && chip !== NOMINEE_CHIP ? [NOMINEE_CHIP.label] : []),
  ];
  return unsaid.length === 0 ? undefined : COPY.shared.line(unsaid);
}

/** The row's state: its one chip, „Aktiv“ for a regular row. */
export function rowState(row: Row): ChipProps {
  return rowChip(row) ?? ACTIVE_CHIP;
}
