import "server-only";

import { COPY } from "./copy/shared";
import { dayOf, formatDateLong } from "./format";
import { mailedLinkTo, ROUTES } from "./routes";
import { SERVER_COPY } from "./serverCopy";

import type { Mail } from "./emailShell";
import type { FLKontaktLinkData } from "./generated/client/types";
import type { MailLink } from "./mailKinds";

const PAGE = SERVER_COPY.kontaktConfirmation;
const DEADLINE = SERVER_COPY.schiedsrichterConfirmation.deadline;

/**
 * What one person an administrator seated on a team's season row is asked, from the facts the Postausgang row holds and
 * the link its hand-out minted: to answer by the seat's own day. One person a mail: an address is one person, so `seats`
 * are every seat that one person holds. `token` is a bearer credential and is never taken apart here.
 */
export function buildKontaktConfirmationEmail(
  { seats, schule, saison_id: saison, deadline }: FLKontaktLinkData,
  { origin, token }: MailLink,
): Mail {
  return {
    audience: "firstContact",
    origin,
    subjectLine: SERVER_COPY.mail.kontakt.subject(schule),
    paragraphs: [
      [PAGE.opening.seasonRow({ record: schule }, saison, COPY.team.seatsHeld(seats)), SERVER_COPY.mail.bewerbung.confirmOrOppose],
      [DEADLINE(formatDateLong(dayOf(deadline)))],
    ],
    button: { label: COPY.page.entryConfirmation, href: mailedLinkTo(origin, ROUTES.kontaktConfirmation, token) },
  };
}
