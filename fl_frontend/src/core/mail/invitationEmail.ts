import "server-only";

import { dayOf, formatDateLong } from "../format";
import { registrierungLinkTo, ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";

import type { FLInvitationData } from "../generated/client/types";
import type { Mail } from "./emailShell";
import type { MailOrigin } from "./mailKinds";

const WORDS = SERVER_COPY.mail.invitation;

/**
 * What one confirmed contact seat is sent: the team's link, standing alone in the highlighted box, since it is to be
 * passed on rather than pressed, and so no button.
 */
export function buildInvitationEmail(
  { team, saison_id: saisonId, token, replaces_mailed_link: replacesMailedLink, registrierung_ends_on: endsOn }: FLInvitationData,
  { origin }: MailOrigin,
): Mail {
  return {
    audience: "notice",
    subjectLine: WORDS.subject(team),
    origin,
    paragraphs: [[WORDS.passOn(saisonId, team), ...(endsOn === null ? [] : [WORDS.endsOn(formatDateLong(dayOf(endsOn)))])]],
    block: { link: registrierungLinkTo(origin, token) },
    afterBlock: [
      ...(replacesMailedLink ? [[WORDS.replaced] as const] : []),
      [WORDS.admission],
      [SERVER_COPY.mail.guide(`${origin}${ROUTES.guideKontakt.path()}`)],
    ],
  };
}
