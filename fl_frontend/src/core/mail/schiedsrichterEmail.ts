import "server-only";

import { COPY } from "../copy/shared";
import { dayOf, formatDateLong } from "../format";
import { mailedLinkTo, ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";

import type { FLSchiedsrichterConfirmationData } from "../generated/client/types";
import type { Mail } from "./emailShell";
import type { MailLink } from "./mailKinds";

const PAGE = SERVER_COPY.schiedsrichterConfirmation;
const ENTRY = SERVER_COPY.entryConfirmation;

/** No season: a referee's entry is bound to none, so the deadline is the only date here. */
export function buildSchiedsrichterConfirmationEmail({ deadline, team }: FLSchiedsrichterConfirmationData, { origin, token }: MailLink): Mail {
  const opening = team === null ? PAGE.opening.league : PAGE.opening.team({ record: team });

  return {
    // A first contact, so the shell closes on the „not you“ line and the objection.
    audience: "firstContact",
    subjectLine: COPY.page.entryConfirmation,
    origin,
    ...(team === null ? {} : { opensOnNoun: true }),
    // Both answers named before the press, in the sentence a contact seat's mail asks them in; then the page's
    // deadline, its day semibold; then what the role asks, which someone entered by another may not know.
    paragraphs: [
      [opening, ENTRY.confirmOrOppose],
      [ENTRY.mailDeadline(formatDateLong(dayOf(deadline)))],
      [SERVER_COPY.mail.guide(`${origin}${ROUTES.guideSchiedsrichter.path()}`)],
    ],
    button: { label: COPY.page.entryConfirmation, href: mailedLinkTo(origin, ROUTES.schiedsrichterConfirmation, token) },
  };
}
