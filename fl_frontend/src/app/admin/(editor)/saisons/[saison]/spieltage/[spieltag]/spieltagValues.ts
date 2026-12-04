import { dayOf } from "@/core/format";

import type { CalendarDay } from "@/core/format";
import type { FLSpieltagAdmin } from "@/core/generated/client/types";

export type SpieltagValues = { start: CalendarDay | null; end: CalendarDay | null };

export const valuesOf = (spieltag: Pick<FLSpieltagAdmin, "start" | "end">): SpieltagValues => ({
  start: dayOf(spieltag.start),
  end: dayOf(spieltag.end),
});

/**
 * The write takes both dates, so a day emptied or one an undated matchday left empty is required; the editor's draft
 * holds the values the save judges, so the browser asks the same.
 */
export const requiredOf = ({ start, end }: Readonly<Record<keyof SpieltagValues, unknown>>): readonly (keyof SpieltagValues)[] => [
  ...(start === null ? (["start"] as const) : []),
  ...(end === null ? (["end"] as const) : []),
];
