import { dayOf, formatPeriod } from "@/core/format";

/** A season as a frame's season menu lists it. */
export const saisonEntryOf = ({ id, start_date, end_date }: { id: string; start_date: string; end_date: string }) => ({
  id,
  span: formatPeriod(dayOf(start_date), dayOf(end_date)),
});
