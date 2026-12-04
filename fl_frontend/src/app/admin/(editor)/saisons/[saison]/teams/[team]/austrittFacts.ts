import { mailToFacts } from "@/core/mailToFacts";

import type { CalendarDay } from "@/core/format";
import type { FLAustrittRecipients } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";

/**
 * Everyone the read names for a day on or after the one typed, or for no day, each once; nobody while no whole day is
 * typed, so the dialog names no mail that is never sent.
 */
export function austrittFactsOf(entries: readonly FLAustrittRecipients[], day: CalendarDay | null): Fact[] {
  if (day === null) return [];

  const named = new Map<string, string>();
  for (const { date, recipients } of entries) {
    if (date !== null && date < day) continue;
    for (const recipient of recipients) {
      named.set(recipient.kind === "team" ? `team/${recipient.team_id}` : `schiedsrichter/${recipient.schiedsrichter_id}`, recipient.name);
    }
  }

  return mailToFacts([...named.values()]);
}
