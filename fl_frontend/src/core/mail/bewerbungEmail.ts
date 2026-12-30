import "server-only";

import { ACCOUNT_COPY } from "../copy/account";
import { COPY } from "../copy/shared";
import { dayOf, formatDateLong } from "../format";
import { mailedLinkTo, ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";
import { TRIKOT_FARBEN } from "../trikotFarben";

import type {
  FLBewerbungAbsageData,
  FLBewerbungLinkData,
  FLBewerbungObjectionData,
  FLBewerbungZusageData,
  FLDeletionNoticeData,
} from "../generated/client/types";
import type { Mail, Sentence } from "./emailShell";
import type { MailLink, MailOrigin } from "./mailKinds";

const WORDS = SERVER_COPY.mail.bewerbung;

/** Where a school starts again: the address naming no season, since the deleted application's own may have ended. */
const toBewerbung = (origin: string) => ({
  label: SERVER_COPY.landing.toBewerbung,
  href: `${origin}${ROUTES.bewerbungRoot.path()}`,
});

/** The last day to confirm, set semibold, and what goes after it: the application, or a Trainer's own entry alone. */
const deadlineSentence = ({ deadline, seats }: FLBewerbungLinkData): Sentence =>
  (seats.every((seat) => seat === "trainer") ? SERVER_COPY.entryConfirmation.mailDeadline : WORDS.deadline)(formatDateLong(dayOf(deadline)));

/** What an accepted application is told, each person naming the seats they were entered for. */
export function buildBewerbungZusageEmail(
  { team, shorthand, saison_id, saison_starts_on, seats, gruppe, trikot_farbe, note }: FLBewerbungZusageData,
  { origin }: MailOrigin,
): Mail {
  const farbe = TRIKOT_FARBEN.find((entry) => entry.value === trikot_farbe);

  return {
    audience: "notice",
    subjectLine: WORDS.zusage.subject(saison_id),
    origin,
    paragraphs: [[WORDS.zusage.lead(team, saison_id), WORDS.zusage.welcome]],
    block: {
      title: COPY.shared.saisonName(saison_id),
      facts: [
        { label: WORDS.zusage.start, value: formatDateLong(dayOf(saison_starts_on)) },
        { label: COPY.team.shorthand, value: shorthand },
        { label: COPY.team.gruppe, value: gruppe },
        // A row either way, an absent colour being a fact too, and the hex beside the name, which alone leaves neighbours
        // such as Grün and Smaragd for a supplier to guess between.
        {
          label: COPY.team.trikotFarbe,
          value: farbe === undefined ? COPY.shared.notProvided : `${farbe.label} (${farbe.hex})`,
        },
        // The one row that differs per reader: each person is told the seats they were entered for.
        { label: WORDS.registeredAs, value: COPY.team.seatsHeld(seats) },
        ...(note === null ? [] : [{ label: COPY.shared.note, value: note }]),
      ],
    },
    afterBlock: [[WORDS.zusage.signIn]],
    button: { label: COPY.shared.verb.signIn, href: `${origin}${ROUTES.signIn.path()}` },
  };
}

/** The decision and the reason it was given, unabridged and last; the backend withholds it from an unconfirmed address. */
export function buildBewerbungAbsageEmail({ team, saison_id, seats, reason }: FLBewerbungAbsageData, { origin }: MailOrigin): Mail {
  return {
    audience: "notice",
    subjectLine: WORDS.absage.subject(saison_id),
    origin,
    paragraphs: [[WORDS.absage.lead(team, saison_id), WORDS.absage.decision]],
    block: {
      title: COPY.shared.saisonName(saison_id),
      facts: [
        // Identification rather than a verdict: it says why the mail reached this reader.
        { label: WORDS.registeredAs, value: COPY.team.seatsHeld(seats) },
        ...(reason === null ? [] : [{ label: COPY.shared.reason, value: reason }]),
      ],
    },
  };
}

/** The confirmation page's own opening, naming the season, the reader and every seat they hold in the application. */
const openingOf = ({ saison_id, seats, name }: FLBewerbungLinkData) =>
  SERVER_COPY.kontaktConfirmation.opening.named(saison_id, COPY.team.seatsHeld(seats), { record: name });

/** What one person is asked to confirm: every seat they hold, answered through the one link. */
export function buildBewerbungConfirmationEmail(data: FLBewerbungLinkData, { origin, token }: MailLink): Mail {
  return {
    audience: "firstContact",
    subjectLine: WORDS.link.subject(data.saison_id),
    origin,
    paragraphs: [
      [openingOf(data), SERVER_COPY.entryConfirmation.confirmOrOppose],
      [SERVER_COPY.kontaktConfirmation.duty(data.seats)],
      [deadlineSentence(data)],
      [SERVER_COPY.mail.guide(`${origin}${ROUTES.guideKontakt.path()}`)],
    ],
    button: { label: COPY.page.entryConfirmation, href: mailedLinkTo(origin, ROUTES.kontaktConfirmation, token) },
  };
}

export function buildBewerbungReminderEmail(data: FLBewerbungLinkData, { origin, token }: MailLink): Mail {
  return {
    audience: "firstContact",
    subjectLine: WORDS.reminder.subject(data.saison_id),
    origin,
    paragraphs: [
      [openingOf(data), SERVER_COPY.entryConfirmation.confirmOrOppose],
      [SERVER_COPY.kontaktConfirmation.duty(data.seats)],
      [deadlineSentence(data)],
    ],
    // A fresh link, minted beside the first one rather than in place of it: a reminder that voided
    // the link somebody is still looking at would punish the reader it is chasing.
    button: { label: COPY.page.entryConfirmation, href: mailedLinkTo(origin, ROUTES.kontaktConfirmation, token) },
  };
}

/** The one deletion notice, the application's arm where it names a season and the account's where it names none. */
export function buildDeletionNoticeEmail({ saison_id }: FLDeletionNoticeData, { origin }: MailOrigin): Mail {
  if (saison_id === null) {
    return {
      audience: "notice",
      subjectLine: ACCOUNT_COPY.erasure.done,
      origin,
      paragraphs: [[ACCOUNT_COPY.erasure.description]],
    };
  }

  return {
    audience: "notice",
    subjectLine: WORDS.erasure.subject(saison_id),
    origin,
    paragraphs: [[SERVER_COPY.mail.deletion.bewerbung.lead(saison_id)]],
    button: toBewerbung(origin),
  };
}

/**
 * What the Ansprechperson is told when a person refuses their entry, by the seats it emptied, with no button, since the
 * next step, „Sitz bearbeiten“, is the league's, and a reply reaches its mailbox.
 */
export function buildBewerbungObjectionEmail({ saison_id, seats, declined, deadline }: FLBewerbungObjectionData, { origin }: MailOrigin): Mail {
  return {
    audience: "notice",
    subjectLine: WORDS.objection.subject(saison_id),
    origin,
    paragraphs: [
      [WORDS.objection.lead(COPY.team.seatsHeld(declined))],
      [WORDS.objection.replace, deadline === null ? WORDS.objection.stands : WORDS.objection.until(formatDateLong(dayOf(deadline)))],
    ],
    block: { title: COPY.shared.saisonName(saison_id), facts: [{ label: WORDS.registeredAs, value: COPY.team.seatsHeld(seats) }] },
  };
}
