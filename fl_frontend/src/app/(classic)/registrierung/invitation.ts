import "server-only";

import { COPY } from "@/core/copy/shared";
import { refusedAs } from "@/core/errors";
import { registrierungenPostInvitationView } from "@/core/generated/client/sdk";
import { SERVER_COPY } from "@/core/serverCopy";
import { linkInvalid } from "@/kit/mailedLinkState";
import { TO_HOME } from "@/kit/StatusCard";

import type { Code, FLInvitationViewResponse } from "@/core/generated/client/types";
import type { EndState } from "@/kit/MailedPage";

const WORDS = SERVER_COPY.registrierung.end;

/** Each a dead link: no live invite or a departed club, a season or club record gone, or a token the backend cannot parse. */
const DEAD: ReadonlySet<Code> = new Set<Code>(["link_invalid", "document_not_found", "payload_refused"]);

/** The team's own link was replaced, or its team is gone: the team holds the one that counts. */
export const TEAM_LINK_INVALID: EndState = linkInvalid(TO_HOME, SERVER_COPY.registrierung.linkFromTeam);

/** Any failure but a dead link reaches the frame's error card, which logs it. */
export async function readInvitation(token: string): Promise<FLInvitationViewResponse | null> {
  return registrierungenPostInvitationView({ token }).catch((error: unknown) => {
    if (refusedAs(error, DEAD)) return null;
    throw error;
  });
}

/**
 * The verdicts stand in the order a reader can act on them: a shut window outranks the rest, a club out of the season
 * is the team's to repair, and a full squad comes last, since it takes a pupil again once a place falls free.
 */
export function endOf(view: FLInvitationViewResponse): EndState | null {
  if (!view.running) {
    return view.saison_status === "past"
      ? { tone: "warn", title: SERVER_COPY.bewerbung.end.over, next: TO_HOME }
      : { tone: "info", title: WORDS.closed, next: TO_HOME };
  }
  if (!view.team_entered) return { tone: "info", title: WORDS.teamNotEntered, next: TO_HOME };
  if (!view.kader_free) return { tone: "info", title: COPY.kader.full, next: TO_HOME };
  return null;
}
