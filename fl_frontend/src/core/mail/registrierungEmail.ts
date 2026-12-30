import "server-only";

import { COPY } from "../copy/shared";
import { dayOf, formatDateLong } from "../format";
import { mailedLinkTo, ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";

import type {
  FLKaderNoticeData,
  FLKaderReleaseData,
  FLRegistrierungAbsageData,
  FLRegistrierungLinkData,
  FLRegistrierungReminderData,
} from "../generated/client/types";
import type { Mail, Paragraph } from "./emailShell";
import type { MailLink, MailOrigin } from "./mailKinds";

const WORDS = SERVER_COPY.mail.registrierung;

/**
 * It names no pupil, since this address has proved nothing and after a typo its stranger is owed no pupil's name; its
 * lead and its deadline are the confirmation page's own, so the mail and the page name one day.
 */
export function buildRegistrierungConfirmationEmail(
  { team, saison_id: saisonId, deadline }: FLRegistrierungLinkData,
  { origin, token }: MailLink,
): Mail {
  return {
    audience: "firstContact",
    // The team is in the subject because a pupil registering for two of them gets two of these, and
    // the season alone does not tell one from the other in an inbox.
    subjectLine: WORDS.confirmation.subject(team),
    origin,
    paragraphs: [
      [SERVER_COPY.registrierungConfirmation.opening({ record: team }, saisonId)],
      [WORDS.confirmation.deadline(formatDateLong(dayOf(deadline)))],
      [SERVER_COPY.mail.guide(`${origin}${ROUTES.guideSpieler.path()}`)],
    ],
    button: { label: COPY.page.registrierungConfirmation, href: mailedLinkTo(origin, ROUTES.registrierungConfirmation, token) },
  };
}

/** To the two people who may answer; no token, since they answer on the team's own page, signed in. */
export function buildRegistrierungReminderEmail(
  { team, team_id: teamId, saison_id: saison, waiting }: FLRegistrierungReminderData,
  { origin }: MailOrigin,
): Mail {
  return {
    audience: "notice",
    subjectLine: WORDS.reminder.subject(team),
    origin,
    paragraphs: [[WORDS.reminder.waiting(team, waiting), WORDS.reminder.act]],
    button: { label: COPY.page.registrierungen, href: `${origin}${ROUTES.teamRegistrierungen.path(teamId, saison)}` },
  };
}

/**
 * The pupil's next step after a decline, by its reason: a team saying the address is somebody else's
 * refused the address rather than the pupil, so that note sends them back with one of their own.
 */
const DECLINE_NEXT_STEPS: Readonly<Record<NonNullable<FLRegistrierungAbsageData["reason"]> | "none", Paragraph>> = {
  other_person: [WORDS.absage.otherPerson, WORDS.absage.registerAgain],
  none: [WORDS.absage.askTeam],
};

/**
 * No button, since the team's decision stands and no page holds anything about it; it names no other person, so whoever
 * holds the mailbox learns that an address is taken and never by whom.
 */
export function buildRegistrierungAbsageEmail({ team, saison_id: saisonId, reason }: FLRegistrierungAbsageData, { origin }: MailOrigin): Mail {
  return {
    audience: "notice",
    subjectLine: WORDS.absage.subject(team),
    origin,
    paragraphs: [[WORDS.absage.lead(team, saisonId)], DECLINE_NEXT_STEPS[reason ?? "none"]],
  };
}

/** No button: the place itself is the news, and the pupil's own pages show it to them signed in. */
export function buildKaderNoticeEmail({ kind, team, saison_id: saisonId, released }: FLKaderNoticeData, { origin }: MailOrigin): Mail {
  const words = SERVER_COPY.mail.kader;

  return {
    audience: "notice",
    subjectLine: words.subject[kind](team),
    origin,
    paragraphs: [[words.lead[kind](team, saisonId), ...(kind === "kader_admitted" && !released ? [words.awaitsRelease] : [])]],
  };
}

/** To each confirmed seat of the team, with no button, as the pupil's own squad notice has none: the release is the news. */
export function buildKaderReleaseEmail({ team, saison_id: saisonId, count }: FLKaderReleaseData, { origin }: MailOrigin): Mail {
  const words = SERVER_COPY.mail.kaderRelease;

  return {
    audience: "notice",
    subjectLine: words.subject(team),
    origin,
    paragraphs: [[words.lead(count, team, saisonId)]],
  };
}
