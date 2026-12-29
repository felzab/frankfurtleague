import "server-only";

import { KOSTENBEITRAG_EUROS } from "../bounds";
import { frontend_config } from "../config";
import { COPY } from "../copy/shared";
import {
  dayOf,
  formatDateLong,
  formatDateLongWithWeekday,
  formatDayAndTime,
  formatDayAndTimeWithWeekday,
  formatEuro,
  formatInstant,
  formatTime,
  timeOf,
} from "../format";
import { ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";

import type { Copy } from "../copy";
import type {
  FLAufstellungReminderData,
  FLAustrittDepartedData,
  FLAustrittNoticeData,
  FLBerichtReminderData,
  FLSpielAwardedData,
  FLSpielEinteilungData,
  FLSpielEinteilungLiftedData,
  FLSpielErgebnisVoidedData,
  FLSpielKostenbeitragData,
  FLSpielMailAnsetzung,
  FLSpielMailAppointment,
  FLSpielMailEntry,
  FLSpielMailErgebnis,
  FLSpielMovedData,
  FLSpielNoticeData,
  FLSpielReinstatedData,
  FLSpielRequestData,
  FLSpielVorschlagDiscardedData,
} from "../generated/client/types";
import type { Fact, Mail, Paragraph, Sentence } from "./emailShell";
import type { MailOrigin } from "./mailKinds";

const WORDS = SERVER_COPY.mail.spiel;
const FACT = COPY.spielplan.fact;

const SCHIEDSRICHTER_PANEL_PATH = ROUTES.areaSchiedsrichter.path();

/** The fixture by its two sides in the fixture's own order, as the schedule lists them. */
const paarung = ({ team1, team2 }: Pick<FLSpielMailAppointment, "team1" | "team2">): Copy =>
  COPY.page.spiel({ record: team1 }, { record: team2 });

const moment = ({ date, time }: FLSpielMailAppointment): string => formatDayAndTime(dayOf(date), timeOf(time));

const momentWithWeekday = ({ date, time }: FLSpielMailAppointment): string => formatDayAndTimeWithWeekday(dayOf(date), timeOf(time));

/** The day and the hour, one fact to a row, so a reader scanning for the day finds it alone. */
const whenFacts = ({ date, time }: FLSpielMailAppointment): Fact[] => [
  { label: FACT.date, value: formatDateLongWithWeekday(dayOf(date)) },
  { label: FACT.time, value: formatTime(timeOf(time)) },
];

const sameSlot = (from: FLSpielMailAppointment, to: FLSpielMailAppointment): boolean => from.date === to.date && from.time === to.time;

const sameSides = (from: FLSpielMailAppointment, to: FLSpielMailAppointment): boolean => from.team1 === to.team1 && from.team2 === to.team2;

/**
 * A move's rows, the slot left naming the pairing it held where the sides changed too, since the block stands under the
 * new pairing; a change keeping the day and the hour names them once, as a „Neu“ row repeating them reads as a move.
 */
function moveFacts(from: FLSpielMailAppointment, to: FLSpielMailAppointment | null): Fact[] {
  if (to === null) return [{ label: COPY.shared.facts.before, value: momentWithWeekday(from) }];
  const sidesChanged = !sameSides(from, to);
  if (sameSlot(from, to)) {
    return [...whenFacts(to), ...(sidesChanged ? [{ label: COPY.shared.facts.before, value: paarung(from) }] : [])];
  }
  const previous = sidesChanged ? WORDS.previousPaarung(paarung(from), momentWithWeekday(from)) : momentWithWeekday(from);
  return [
    { label: COPY.shared.facts.before, value: previous },
    { label: COPY.shared.facts.after, value: momentWithWeekday(to) },
  ];
}

/** Whether a change kept the day and the hour and changed the sides: a new pairing at its slot, which nothing moved. */
const paarungOnly = (from: FLSpielMailAppointment, to: FLSpielMailAppointment): boolean => sameSlot(from, to) && !sameSides(from, to);

/** A move's subject: the day it went to, its new hour where it kept the day, or that day alone where only the ground changed. */
function movedSubjectOf(from: FLSpielMailAppointment, to: FLSpielMailAppointment): Copy {
  if (from.date !== to.date) return WORDS.movedSubject(dayOf(to.date));
  return from.time === to.time ? WORDS.movedFromSubject(dayOf(to.date)) : WORDS.movedTimeSubject(dayOf(to.date), timeOf(to.time));
}

/**
 * What a question about a fixture opens on where the reader was last told another slot, or that the match is off: that
 * mail is then the one telling them, so its subject and its lead say so ahead of the question.
 */
function changeOf({
  ansetzung,
  moved_from: movedFrom,
  reinstated,
}: Pick<FLSpielEinteilungData, "ansetzung" | "moved_from" | "reinstated">): { subjectLine: Copy | null; lead: Sentence } | null {
  if (reinstated) {
    return { subjectLine: WORDS.reinstatedSubject(dayOf(ansetzung.date)), lead: WORDS.reinstated(paarung(ansetzung), moment(ansetzung)) };
  }
  if (movedFrom === null) return null;
  // A new pairing at its slot moved nothing, so the question keeps its own subject.
  return paarungOnly(movedFrom, ansetzung)
    ? { subjectLine: null, lead: WORDS.newPaarung(paarung(ansetzung)) }
    : { subjectLine: movedSubjectOf(movedFrom, ansetzung), lead: WORDS.moved(paarung(ansetzung)) };
}

function ansetzungBlock(
  ansetzung: FLSpielMailAnsetzung,
  movedFrom: FLSpielMailAppointment | null,
  more: readonly Fact[] = [],
): NonNullable<Mail["block"]> {
  const when = movedFrom === null ? whenFacts(ansetzung) : moveFacts(movedFrom, ansetzung);
  // A move that kept the day, the hour and both sides changed the ground, the one part of an Ansetzung left.
  const spielortOnly = movedFrom !== null && sameSlot(movedFrom, ansetzung) && sameSides(movedFrom, ansetzung);

  // A ground nobody assigned, in words: a mail has no glyph for it.
  return {
    title: paarung(ansetzung),
    facts: [
      ...when,
      { label: spielortOnly ? WORDS.newSpielort : FACT.spielort, value: ansetzung.spielort ?? COPY.shared.notProvided },
      ...more,
    ],
  };
}

/**
 * One cost to a row, so a reader sees which is still open, the sum once none is, then the account and the transfer's
 * reference where the host names one.
 */
function costFacts({
  team,
  spiel_nr: spielNr,
  kostenbeitrag_mietpreis: mietpreis,
  kostenbeitrag_payment: payment,
  kostenbeitrag_due_on: dueOn,
}: Pick<FLSpielRequestData, "team" | "spiel_nr" | "kostenbeitrag_mietpreis" | "kostenbeitrag_payment" | "kostenbeitrag_due_on">): Fact[] {
  const iban = frontend_config.KOSTENBEITRAG_IBAN;
  return [
    { label: WORDS.costs.kostenbeitrag, value: formatEuro(KOSTENBEITRAG_EUROS) },
    { label: WORDS.costs.mietpreis, value: formatEuro(mietpreis) },
    { label: WORDS.costs.payment, value: payment === null ? WORDS.costs.unsettled : formatEuro(payment) },
    ...(payment === null ? [] : [{ label: WORDS.costs.total, value: formatEuro(KOSTENBEITRAG_EUROS + mietpreis + payment) }]),
    { label: WORDS.costs.dueOn, value: formatDateLong(dayOf(dueOn)) },
    ...(iban === undefined
      ? []
      : [
          { label: WORDS.costs.transferTo, value: WORDS.costs.account(iban) },
          { label: WORDS.costs.reference, value: WORDS.costs.referenceOf({ record: team }, spielNr) },
        ]),
  ];
}

/** A notice whose lead opens on a pairing or a club's name, which the shell keeps capitalised under the greeting. */
const onNoun = (mail: Mail): Mail => ({ ...mail, opensOnNoun: true });

/** The deadline and the first-answer rule: either signatory answers, so a reader told nothing takes a date already answered for one lost. */
const answerParagraph = (deadline: string): Paragraph => [WORDS.answerUntil(formatDateLong(dayOf(deadline))), WORDS.firstAnswerCounts];

/** A club's request to confirm a fixture, or its reminder; no token, since the reader answers on the team's own pages, signed in. */
export function buildSpielRequestEmail(data: FLSpielRequestData, { origin }: MailOrigin): Mail {
  const { kind, team, team_id: teamId, saison_id: saison, ansetzung, deadline, moved_from: movedFrom, asked_again: askedAgain } = data;
  const day = dayOf(ansetzung.date);
  const ask = WORDS.confirmAsk({ record: team });
  const change = changeOf(data);
  const reminds = kind === "spiel_reminder";
  const opening = change?.lead ?? (reminds ? WORDS.noAnswerYet : null);

  return {
    audience: "notice",
    subjectLine: change?.subjectLine ?? (reminds ? WORDS.reminderSubject(day) : WORDS.requestSubject(day)),
    origin,
    paragraphs: [opening === null ? [ask] : [opening, ask]],
    ...(change?.subjectLine ? { opensOnNoun: true } : {}),
    block: ansetzungBlock(ansetzung, movedFrom, costFacts(data)),
    afterBlock: askedAgain ? [[WORDS.costs.paidCounts], answerParagraph(deadline)] : [answerParagraph(deadline)],
    button: { label: COPY.shared.end.toOverview, href: `${origin}${ROUTES.teamOverview.path(teamId, saison)}` },
  };
}

/**
 * A club's share after a save changed it, in the request's own block with the fee's half filled; no button, nothing being
 * left to answer.
 */
export function buildSpielKostenbeitragEmail(data: FLSpielKostenbeitragData, { origin }: MailOrigin): Mail {
  const { ansetzung } = data;

  return {
    ...noticeEmail(
      WORDS.kostenanteilSubject(dayOf(ansetzung.date)),
      origin,
      [WORDS.shareSettled(paarung(ansetzung))],
      ansetzungBlock(ansetzung, null, costFacts(data)),
    ),
    afterBlock: [[WORDS.costs.paidCounts]],
  };
}

/** The referee's word that they are booked; no token, since they answer on their own panel, signed in. */
export function buildSpielEinteilungEmail(data: FLSpielEinteilungData, { origin }: MailOrigin): Mail {
  const { ansetzung, payment, moved_from: movedFrom } = data;
  const change = changeOf(data);

  return {
    audience: "notice",
    subjectLine: change?.subjectLine ?? WORDS.bookedSubject(dayOf(ansetzung.date)),
    origin,
    paragraphs: [[change?.lead ?? WORDS.booked(paarung(ansetzung)), WORDS.sayYesOrNo]],
    ...(change?.subjectLine ? { opensOnNoun: true } : {}),
    block: ansetzungBlock(ansetzung, movedFrom, [{ label: COPY.shared.payment, value: formatEuro(payment) }]),
    button: { label: COPY.shared.end.toOverview, href: `${origin}${SCHIEDSRICHTER_PANEL_PATH}` },
  };
}

/** The word to a referee that they no longer referee a fixture they were told of: nothing is left for them to answer. */
function unbookedEmail(appointment: FLSpielMailAppointment, origin: string): Mail {
  return {
    audience: "notice",
    subjectLine: WORDS.unbookedSubject(dayOf(appointment.date)),
    origin,
    paragraphs: [[WORDS.unbooked(paarung(appointment), moment(appointment))]],
  };
}

/** A notice naming a fixture, with no button: nothing is left to answer, and no later mail is promised. */
function noticeEmail(subjectLine: Copy, origin: string, paragraph: Paragraph, block?: Mail["block"]): Mail {
  return {
    audience: "notice",
    subjectLine,
    origin,
    paragraphs: [paragraph],
    ...(block ? { block } : {}),
  };
}

/**
 * The word that a fixture a party was asked about will not be played, by its event: the slot it was asked about, and
 * after a no-show the side the match counts for, as the match page's callout says it. No later mail is promised.
 */
function cancelledEmail({ appointment, sonderereignis }: FLSpielNoticeData, origin: string): Mail {
  const day = dayOf(appointment.date);
  const { cancelled } = WORDS;
  const { consequence } = COPY.spielplan.sonderereignis;
  const when = moment(appointment);
  const spiel = paarung(appointment);

  switch (sonderereignis) {
    case "ausgefallen":
      return onNoun(noticeEmail(cancelled.ausgefallen.subject(day), origin, [cancelled.ausgefallen.lead(spiel, when)]));
    case "annulliert":
      return onNoun(noticeEmail(cancelled.annulliert.subject(day), origin, [cancelled.annulliert.lead(spiel, when)]));
    // The side that stayed away, then the one the match is counted for.
    case "nichtantreten_team1":
    case "nichtantreten_team2": {
      const [absent, opponent] =
        sonderereignis === "nichtantreten_team1" ? [appointment.team1, appointment.team2] : [appointment.team2, appointment.team1];
      return onNoun(
        noticeEmail(cancelled.nichtantreten.subject(day), origin, [
          cancelled.nichtantreten.lead({ record: absent }, when),
          consequence.nichtantreten({ record: opponent }),
        ]),
      );
    }
  }
}

/**
 * The word that a fixture a party was asked about moved, where no request about its new slot goes now, or will not be
 * played; no button, nothing being left to answer here, and no later mail promised.
 */
export function buildSpielNoticeEmail(data: FLSpielMovedData | FLSpielNoticeData, { origin }: MailOrigin): Mail {
  if (data.kind === "spiel_cancelled") return cancelledEmail(data, origin);

  const { appointment, moved_to: movedTo, stays } = data;

  // Taken off the fixture by the move, only a club gets the void notice naming the slot left alone, since a referee
  // taken off is told by the lifted Einteilung.
  if (movedTo === null && !stays) {
    return noticeEmail(WORDS.voidSubject(dayOf(appointment.date)), origin, [WORDS.void(paarung(appointment), moment(appointment))]);
  }

  const lead: Paragraph = [WORDS.moved(paarung(movedTo ?? appointment))];

  if (movedTo === null) {
    return onNoun(
      noticeEmail(WORDS.movedFromSubject(dayOf(appointment.date)), origin, lead, {
        title: paarung(appointment),
        facts: moveFacts(appointment, null),
      }),
    );
  }

  // A new pairing at the slot moved nothing: the subject says the slot stands, the lead names the new pairing, and the
  // block the pairing left.
  if (paarungOnly(appointment, movedTo)) {
    return noticeEmail(
      WORDS.keptSubject(dayOf(movedTo.date)),
      origin,
      [WORDS.newPaarung(paarung(movedTo))],
      ansetzungBlock(movedTo, appointment),
    );
  }

  return onNoun(noticeEmail(movedSubjectOf(appointment, movedTo), origin, lead, ansetzungBlock(movedTo, appointment)));
}

/**
 * The word that a fixture whose call-off a party was told of takes place after all, around the slot it holds now, as
 * the call-off's own notice names its slot.
 */
export function buildSpielReinstatedEmail({ appointment }: FLSpielReinstatedData, { origin }: MailOrigin): Mail {
  return onNoun(
    noticeEmail(WORDS.reinstatedSubject(dayOf(appointment.date)), origin, [WORDS.reinstated(paarung(appointment), moment(appointment))]),
  );
}

/** The word to a referee that their Einteilung is lifted, whoever took them off the fixture. */
export function buildSpielEinteilungLiftedEmail({ appointment }: FLSpielEinteilungLiftedData, { origin }: MailOrigin): Mail {
  return unbookedEmail(appointment, origin);
}

/**
 * The word to a club that the league kept the date it declined and proposed another for: its answer said the league
 * decides, and nothing else tells it the league has.
 */
export function buildSpielVorschlagDiscardedEmail({ appointment }: FLSpielVorschlagDiscardedData, { origin }: MailOrigin): Mail {
  return onNoun(noticeEmail(WORDS.keptSubject(dayOf(appointment.date)), origin, [WORDS.kept(paarung(appointment), moment(appointment))]));
}

/**
 * The one reminder to a club that a fixture's line-up is missing, naming the moment the backend counted it due; no
 * token, since the reader enters it on the team's own pages, signed in.
 */
export function buildAufstellungReminderEmail(
  { team, team_id: teamId, saison_id: saison, ansetzung, due_at: dueAt }: FLAufstellungReminderData,
  { origin }: MailOrigin,
): Mail {
  const words = SERVER_COPY.mail.aufstellung;

  return {
    audience: "notice",
    subjectLine: words.reminderSubject(dayOf(ansetzung.date)),
    origin,
    paragraphs: [[words.missing({ record: team })]],
    block: ansetzungBlock(ansetzung, null),
    afterBlock: [[words.dueUntil(formatInstant(dueAt))]],
    button: { label: COPY.shared.end.toOverview, href: `${origin}${ROUTES.teamOverview.path(teamId, saison)}` },
  };
}

/** The one reminder to a match's referee that its report is missing; no token, since they write it on its own page, signed in. */
export function buildBerichtReminderEmail(
  { spiel_id: spielId, saison_id: saison, ansetzung }: FLBerichtReminderData,
  { origin }: MailOrigin,
): Mail {
  const words = SERVER_COPY.mail.bericht;

  return {
    ...noticeEmail(words.reminderSubject(dayOf(ansetzung.date)), origin, [words.missing], ansetzungBlock(ansetzung, null)),
    button: { label: words.toSpielbericht, href: `${origin}${ROUTES.schiedsrichterSpielbericht.path(saison, spielId)}` },
  };
}

/** A result's row value, its shoot-out's goals added as a match's row shows it, or in words where the match held none. */
const ergebnisOf = (ergebnis: FLSpielMailErgebnis | null): Copy =>
  ergebnis === null ? COPY.spielplan.noErgebnis : COPY.spielplan.score(ergebnis.tore, ergebnis.elfmeterschiessen);

/** The match's moment, the rows naming a match a result mail is about, whose subject names its number. */
const resultFacts = ({ date, time, ...spiel }: FLSpielMailEntry): Fact[] =>
  date !== null && time !== null ? whenFacts({ ...spiel, date, time }) : [{ label: FACT.date, value: WORDS.when(dayOf(date), timeOf(time)) }];

/**
 * The word to both clubs of a played match that the league declared it lost for one side: the club it counts for, and
 * the result before and after.
 */
export function buildSpielAwardedEmail(
  { spiel_nr: spielNr, spiel, lost_by: lostBy, before, after }: FLSpielAwardedData,
  { origin }: MailOrigin,
): Mail {
  const winner = lostBy === "team1" ? spiel.team2 : spiel.team1;

  return noticeEmail(WORDS.awardedSubject(spielNr, winner), origin, [WORDS.awarded(paarung(spiel), winner)], {
    title: paarung(spiel),
    facts: [
      ...resultFacts(spiel),
      { label: COPY.shared.facts.before, value: ergebnisOf(before) },
      { label: COPY.shared.facts.after, value: ergebnisOf(after) },
    ],
  });
}

/** The word to both clubs that played a match that a save deleted its result, naming the match whose change caused it. */
export function buildSpielErgebnisVoidedEmail(
  { spiel_nr: spielNr, spiel, voided, caused_by_spiel_nr: causedBy }: FLSpielErgebnisVoidedData,
  { origin }: MailOrigin,
): Mail {
  return noticeEmail(WORDS.voidedSubject(spielNr), origin, [WORDS.voided(paarung(spiel), causedBy)], {
    title: paarung(spiel),
    facts: [...resultFacts(spiel), { label: COPY.shared.facts.before, value: ergebnisOf(voided) }],
  });
}

/**
 * The word to an opponent that a club left the season, listing the fixtures left open between them, an undated one by
 * what is still to settle, and that they will probably not be played.
 */
export function buildAustrittNoticeEmail({ team, saison_id: saison, spiele }: FLAustrittNoticeData, { origin }: MailOrigin): Mail {
  const words = SERVER_COPY.mail.austrittNotice;

  return {
    ...noticeEmail(words.subject(team), origin, [words.lead(team, saison)], {
      title: COPY.page.spiele,
      facts: spiele.map((spiel) => ({
        label: WORDS.when(dayOf(spiel.date), timeOf(spiel.time)),
        value: paarung(spiel),
      })),
      labelsWrap: true,
    }),
    afterBlock: [[words.probablyNotPlayed(spiele.length)]],
  };
}

/**
 * The word to the departed club's own seats and pupils, in the opponents' subject and lead: an exit names its route and
 * its day, and a replacement before the season's start neither.
 */
export function buildAustrittDepartedEmail({ team, saison_id: saison, austritt }: FLAustrittDepartedData, { origin }: MailOrigin): Mail {
  const words = SERVER_COPY.mail.austrittNotice;

  return noticeEmail(
    words.subject(team),
    origin,
    [words.lead(team, saison), words.registrierungenDeleted],
    austritt === null
      ? undefined
      : {
          title: COPY.shared.austritt[austritt.type].label,
          facts: [{ label: COPY.shared.facts.effectiveFrom, value: formatDateLong(dayOf(austritt.date)) }],
        },
  );
}
