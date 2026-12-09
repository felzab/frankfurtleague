import "server-only";

import { mailedLinkTo, ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";

import type { FLInvitationData } from "../generated/client/types";
import type { Mail } from "./emailShell";
import type { MailLink } from "./mailKinds";

const WORDS = SERVER_COPY.mail.invitation;

/**
 * What one confirmed contact seat is sent: the team's link, standing alone in the highlighted box, since it is to be
 * passed on rather than pressed, and so no button.
 */
export function buildInvitationEmail(
  { team, saison_id: saisonId, replaces_mailed_link: replacesMailedLink }: FLInvitationData,
  { origin, token }: MailLink,
): Mail {
  return {
    audience: "notice",
    subjectLine: WORDS.subject(team),
    origin,
    paragraphs: [[WORDS.passOn(saisonId, team)]],
    block: { link: mailedLinkTo(origin, ROUTES.registrierung, token) },
    afterBlock: replacesMailedLink ? [[WORDS.replaced], [WORDS.admission]] : [[WORDS.admission]],
  };
}
