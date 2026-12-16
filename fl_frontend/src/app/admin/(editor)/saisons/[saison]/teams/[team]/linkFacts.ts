import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayAfter } from "@/core/dayArithmetic";
import { dayOf, formatDate } from "@/core/format";

import type { Copy } from "@/core/copy";
import type { FLSaisonStatus, FLTeamLinkState, FLTeamSaisonFacts } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";

const WORDS = ADMIN_COPY.team;
const LINK_WORDS = ADMIN_COPY.saison;

/**
 * A planned season's link is shut until its activation and a finished season's closure is the lock line's, so only a
 * running season's shut link is said.
 */
function linkStateOf({ skipped, invitation, paused, running }: FLTeamLinkState, status: FLSaisonStatus): Copy {
  if (skipped === "no_kontakt_block" || skipped === "no_confirmed_kontaktperson") return LINK_WORDS.noConfirmedAddress;
  if (invitation === null) return LINK_WORDS.noLinkYet;
  if (paused) return LINK_WORDS.registrierungPaused;
  if (!running && status === "active") return LINK_WORDS.noRegistrierungWindow;
  return invitation.sent_at === null ? COPY.shared.state.linkNotSent : LINK_WORDS.linkSentOn(dayOf(invitation.sent_at));
}

/** Why the link's mail cannot go: its season takes no registration, so the link would open closed. */
export function sendLockOf(
  { paused }: Pick<FLTeamLinkState, "paused">,
  { registrierung_end: end, status }: Pick<FLTeamSaisonFacts, "registrierung_end" | "status">,
): Copy | undefined {
  if (end === null) return LINK_WORDS.noRegistrierungWindow;
  if (status !== "active") return LINK_WORDS.sendUntilActive;
  return paused ? LINK_WORDS.registrierungPaused : undefined;
}

/** An entry is a Nachnominierung from the day after the window's end, since the end itself still takes an ordinary one. */
export function linkFactsOf(
  link: FLTeamLinkState,
  { registrierung_end: end, status }: Pick<FLTeamSaisonFacts, "registrierung_end" | "status">,
): Fact[] {
  return [
    { label: COPY.shared.facts.state, value: linkStateOf(link, status) },
    { label: WORDS.nomineeFrom, value: end === null ? COPY.shared.noValue : { record: formatDate(dayAfter(dayOf(end))) }, figures: true },
  ];
}
