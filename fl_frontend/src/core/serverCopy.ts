import "server-only";

import {
  AUFSTELLUNG_DUE_DAYS,
  AUFSTELLUNG_LOCK_HOURS,
  AUFSTELLUNG_REMINDER_DAYS,
  REGISTRIERUNG_REMINDER_DAYS,
  SPIEL_REMINDER_DAYS,
  SPIEL_REQUEST_LEAD_DAYS,
  SPIELBESTAETIGUNG_DEADLINE_DAYS,
} from "./bounds";
import { KONTAKT_EMAIL, VEREIN_ADDRESS, VEREIN_NAME, VEREINSREGISTER, VORSTAND_JOINTLY } from "./brand";
import {
  boundBy,
  catalogue,
  GRANT,
  lineOf,
  LOCK,
  NIEDERLAGE,
  runsText,
  SCHIEDSRICHTERSCHEIN,
  SIEG,
  spieleNamed,
  textOf,
  VERB,
  waitWords,
} from "./copy";
import { ADMIN_COPY } from "./copy/admin";
import { AREA_COPY } from "./copy/area";
import { PUBLIC_COPY } from "./copy/public";
import { COPY } from "./copy/shared";
import {
  dayOf,
  formatDateLong,
  formatDayAndTime,
  formatErgebnis,
  formatEuro,
  formatInstant,
  formatInstantShort,
  formatInstantWithWeekday,
  formatList,
  formatNumber,
  formatOrdinal,
  formatSigned,
  formatTime,
  timeOf,
} from "./format";

import type { Copy, TextLink, Wait, Words } from "./copy";
import type { CalendarDay, Pair, TimeOfDay } from "./format";
import type {
  Code,
  FLBookingResource,
  FLCardColour,
  FLGrantChange,
  FLKontaktSeat,
  FLOutboxHandout,
  FLOverviewCardName,
  FLPictureRemovedData,
  FLRefusedField,
  FLReportData,
  FLReportReason,
  FLSaisonForfeitErgebnis,
  FLSaisonPoints,
  FLSpielAnnouncement,
  FLSpielberichtOpenState,
  FLTabelleResponse,
  FLWithdrawalNoticeChoice,
  FLWithdrawalNoticeSeat,
  Rule,
} from "./generated/client/types";
import type { ROUTES } from "./routes";

/** The route keys of the pages a search engine may list. */
type ListedRoute = { [Key in keyof typeof ROUTES]: (typeof ROUTES)[Key]["crawl"] extends "index" ? Key : never }[keyof typeof ROUTES];

const { team1, team2 } = COPY.shared.teamPair;
const ownerTier = COPY.shared.owner;

const PLATZ = "Platz";
const DIFFERENZ = "Diff.";
const SPIELE_SHORT = "Sp.";
const SIEGE_SHORT = "S";
const UNENTSCHIEDEN_SHORT = "U";
const NIEDERLAGEN_SHORT = "N";
const PUNKTE_SHORT = "Pkt.";
// What parts clubs level on points, in the order the standing applies it, the season's choice in the words its editor
// offers it by.
const MEETING = `${COPY.shared.direkterVergleich} (nur bei zwei Teams)`;
const TIEBREAK = {
  tordifferenz: `${COPY.shared.tordifferenz}, ${COPY.shared.tore}, ${MEETING}`,
  direkter_vergleich: `${MEETING}, ${COPY.shared.tordifferenz}, ${COPY.shared.tore}`,
} satisfies Record<FLTabelleResponse["tiebreak_order"], string>;
// Each result's mark with the points it scores, „S 3, U 1, N 0“.
const pointsOf = (scored: ReadonlyArray<readonly [string, number]>) =>
  scored.map(([mark, points]) => `${mark} ${formatNumber(points)}`).join(", ");
const SIEGE_ELFMETERSCHIESSEN = "SE";
const NIEDERLAGEN_ELFMETERSCHIESSEN = "NE";
// The two shoot-out marks in one line of the key, „SE/NE: Sieg/Niederlage im Elfmeterschießen“.
const ELFMETERSCHIESSEN_MARKS = `${SIEGE_ELFMETERSCHIESSEN}/${NIEDERLAGEN_ELFMETERSCHIESSEN}: ${SIEG}/${NIEDERLAGE} im ${COPY.spielplan.elfmeterschiessen}`;
const SPIELBETRIEB = "Spielbetrieb";
// The points a forfeit leaves the side that stayed away, „null Punkten“ for none as the league's rules have always read.
const punkteWith = (points: number) => (points === 0 ? "null Punkten" : boundBy(formatNumber(points), points === 1 ? "Punkt" : "Punkten"));
// The status cards' titles, which a season's stage card and the landing's band say as sentences with their stop.
const BEWERBUNG_CLOSED = "Das Bewerbungsfenster ist geschlossen";
const bewerbungOpensOn = (day: CalendarDay) => `Das Bewerbungsfenster öffnet am ${formatDateLong(day)}`;
const REGISTRIERUNG_CLOSED = "Die Registrierung ist geschlossen";
const REGISTRIERUNG_LINK_FROM_TEAM = "Den Registrierungslink bekommst du von deinem Team";
// The landing band's two sentences while a window is open.
const windowOpenUntil = (until: CalendarDay) => `Das Bewerbungsfenster ist bis ${formatDateLong(until)} offen.`;
const startsOn = (start: Date) => `Die Saison beginnt am ${formatDateLong(start)}.`;
const gruppeName = COPY.shared.saisonPages.gruppe;
const platzName = (platz: number) => `${formatOrdinal(platz)} ${PLATZ}`;

// A fixture's ground or referee booked too near another fixture, and a side out of the season, keyed by the path the
// save, the adoption of a proposed date and a club's proposal name.
const tooNear =
  (booked: (at: string) => string) =>
  ({ hours, time }: FLRefusedField["ctx"]) =>
    typeof hours === "number" && typeof time === "string"
      ? `${booked(formatTime(timeOf(time)))}, nötig sind ${boundBy(formatNumber(hours), "Stunden")} Abstand.`
      : undefined;
const DOUBLE_BOOKED = {
  spielort: tooNear((at) => `Der Spielort ist um ${at} belegt`),
  schiedsrichter: tooNear((at) => `Die eingeteilte Person pfeift um ${at}`),
};
const departed = (team: Words) => `${textOf(team)} ist aus der Saison ausgeschieden.`;
const DISQUALIFIED = { team1: departed(team1), team2: departed(team2) };
const ADDRESS_CONFIRMED = "Adresse bestätigt";
const ERASED_FOR_GOOD = "Alles oben wird endgültig gelöscht";

type MailKind = FLOutboxHandout["data"]["kind"];
type RefusalSentence = string | ((context: FLRefusedField["ctx"]) => string | undefined);

// The words a mail's subject and its name in the administration share.
const MAIL_NAME = {
  request: "Anfrage",
  kostenanteil: "Kostenanteil",
  booked: "Einteilung",
  moved: "Verlegt",
  newSpielort: "Neuer Spielort",
  reinstated: "Findet statt",
  unbooked: "Nicht mehr eingeteilt",
  objection: "Widerspruch zum Eintrag",
  zusage: "Zusage",
  absage: "Absage",
  passkeyAdded: "Passkey eingerichtet",
  passkeyErased: "Passkey gelöscht",
  addressChanged: "E-Mail-Adresse geändert",
  addressUnchanged: "E-Mail-Adresse nicht geändert",
  reported: "Bild gemeldet",
};
const counted = (count: number, one: string, many: string) => boundBy(formatNumber(count), count === 1 ? one : many);
/** A span of days, in weeks where they make whole ones: „3 Wochen“, „1 Tag“. */
const daySpan = (days: number) => (days % 7 === 0 ? counted(days / 7, "Woche", "Wochen") : counted(days, "Tag", "Tage"));
/** How long before a match its parties are first asked: the lead ahead of an answer's deadline, and from there to the match. */
const SPIEL_REQUEST_DAYS = SPIEL_REQUEST_LEAD_DAYS + SPIELBESTAETIGUNG_DEADLINE_DAYS;
const BEFORE_SPIEL = `${counted(SPIEL_REQUEST_DAYS, "Tag", "Tage")} vor dem Spiel, nach einer Änderung erneut`;
const SIGN_IN_SUBJECT = "Dein Anmeldecode";
const DATES = "Termine";
const OVERVIEW_HEADING = "Auf einen Blick";
const PARENTS_CONSENT = "unter 18 mit der Zustimmung deiner Eltern";
const TROUBLE_HEADING = "Bei Problemen";
const NO_CODE_QUESTION = "Warum bekomme ich keinen Code?";
/** The pupils' and the referees' guide, who decide on their name and their photos alike. */
const NAME_HEADING = "Dein Name und deine Fotos";
const nameApart = (link: TextLink) =>
  [
    `Über deinen Namen und deine Fotos entscheidest du einzeln, jeweils für die Website und für Instagram. Das kannst du jederzeit ändern, unter „${COPY.template.account}“ und „`,
    link,
    "“.",
  ] as const;
const PERSON_ONLY = "Die Person selbst";
const missing = (label: Copy) => `${label} fehlt`;
const BERICHT_MISSING = missing(COPY.spielplan.spielbericht);
const ERASURE = "Löschung";
const ADMINISTRATION_ACCESS = "Zugang zur Verwaltung";

// An entry's deadline, around its day, which a mail sets semibold and a page writes in the sentence's weight (`runsText`).
const entryDeadline = (day: string) => ["Bestätigst du nicht bis zum ", { strong: day }, ", löschen wir deinen Eintrag."] as const;
// The same in an application to its two signatories, its day the one the application ends on as it stands: the earlier of
// the two still silent, since either's lapse takes the whole application.
const bewerbungDeadline = (day: string) =>
  [
    "Bestätige bis zum ",
    { strong: day },
    ". Bestätigt die Ansprechperson oder die Stellvertretung nicht rechtzeitig, löschen wir die Bewerbung.",
  ] as const;
// The same in a pupil's registration, which goes alone.
const registrierungDeadline = (day: string) => ["Bestätigst du nicht bis zum ", { strong: day }, ", löschen wir deine Registrierung."] as const;
// Around the league's address, which a mail sets as its link and the privacy notice as plain text.
const objectionRight = <Contact>(contact: Contact) =>
  [
    "Aus Gründen deiner besonderen Situation kannst du der Verarbeitung deiner Daten jederzeit widersprechen (Art.\u00A021 DSGVO). Eine E-Mail an ",
    contact,
    " genügt.",
  ] as const;
// Around the privacy notice's link, which the page draws.
const more = (link: TextLink) => ["Mehr unter ", link, "."] as const;
// What an objection does to a contact's seat on a season row and to a referee's entry, each erased in its own write.
const OBJECTION_DELETES_ENTRY = "Widersprichst du, löschen wir deinen Eintrag.";
// The agreement's own heading of its Anlage 1.
const SPIELORDNUNG_TITLE = "Wettbewerbs- und Fußballordnung";
// The day a legal page's words took effect, under its title.
const legalAsOf = (day: CalendarDay) => `Stand: ${formatDateLong(day)}`;

/** How long the privacy notice's table says a season's data of a person stands. */
const YEAR_AFTER = "bis zum 31.\u00A0Dezember des Jahres nach der Saison";

/**
 * The bounds the code holds that the privacy notice's retention table states, the frontend's and the ones the backend
 * publishes, passed by its page. An hour read „1 Stunde“ is typed as its one figure, the singular being the sentence's.
 */
type RetentionBounds = {
  /** The backend's one `CONFIRMATION_DEADLINE_DAYS`, which bounds every row's unconfirmed and declined items alike. */
  confirmationDays: number;
  codeMinutes: number;
  /** The hour both of an address's hashes stand, the mailbox's and the mail count's. */
  hashHours: 1;
  /** The days a session's row stands past its last use, which the library's sliding expiry and the TTL index keep. */
  sessionDays: number;
  /** How many years past its own a ban runs, the backend's `BAN_DURATION_YEARS`. */
  banYears: number;
  /** The years the Protokoll keeps a row, which the table states in months. */
  actionLogYears: number;
  /** The days a sent or given-up mail's row stands. */
  outboxRetentionDays: number;
};

/** A period of whole years as the notice states it, in months: the Protokoll's year reads „12 Monate“. */
const monthsOf = (years: number) => formatNumber(12 * years);

/** The match between the two losers of the semi-finals. */
const PLATZ_3 = "Spiel um Platz 3";

/**
 * The catalogue's entries only the server reads, so no client bundle carries them: a bundler keeps all of an object a
 * client module imports.
 */
export const SERVER_COPY = catalogue({
  /**
   * A refusal's sentence on the status line, by the backend's code, on every screen whose write answers it: a gate,
   * which names no box, or a field's fault on a screen showing no box for that field, such as the adoption of a
   * proposed date, which moves a fixture from a row. A fault on a box the screen shows takes its field phrase, so a
   * code raised only on boxes every screen shows holds no sentence. Where one code is about one of several fields, its
   * sentence is keyed by the first name of the path the backend names, so it says which; a path it holds no sentence
   * for reads the stale-page line. A sentence naming the bounds its refusal carries is a function of them, answering
   * `undefined` where one it names is missing.
   */
  refusalLine: {
    saison_past: "Diese Saison ist abgeschlossen.",
    spiel_outside_spieltag: "Dieses Datum liegt vor dem Spieltag oder nach der Saison.",
    state_forfeit_without_two_sides: "Beide Teams stehen noch nicht fest.",
    /** A result, a no-show or an abandonment saved before the season's start, which a match editor read since locks. */
    ergebnis_before_saison_start: "Die Saison hat noch nicht begonnen.",
    /**
     * A retired venue or referee a fixture keeps where its save reopens or moves it, which the editor shows marked: a
     * deleted one is a page read before the deletion, which the same sentence sends to the same box.
     */
    booking_unknown_resource: {
      spielort: "Der Spielort ist stillgelegt.",
      schiedsrichter: "Die eingeteilte Person ist stillgelegt.",
    },
    /** The kept referee a save moving the match judges again, on a screen with no referee box such as the adoption. */
    booking_without_schein: `Der ${SCHIEDSRICHTERSCHEIN} der eingeteilten Person ist nicht geprüft.`,
    booking_schein_expires: ({ latest }: FLRefusedField["ctx"]) =>
      typeof latest === "string"
        ? `Der ${SCHIEDSRICHTERSCHEIN} der eingeteilten Person gilt nur bis ${formatDateLong(dayOf(latest))}.`
        : undefined,
    booking_own_team: "Das Team der eingeteilten Person spielt in diesem Spiel.",
    spiel_double_booked: DOUBLE_BOOKED,
    /**
     * The reactivation of a retired referee whose address a live one holds now, on a screen with no address box; a
     * screen showing the box keeps its phrase.
     */
    kontakt_email_taken: { kontakt: "Die Adresse ist schon vergeben." },
    /** The owner's own deletion, on `/erasure` and in Konto: the handover frees the account first. */
    owner_erasure: `Mit der ${ownerTier} lässt sich das Konto nicht löschen.`,
    /** An administrator's own address, which only Konto changes or deletes. */
    own_address: "Für deine eigene Adresse geht das nur im Konto.",
    /** A holder's address, one sentence on an erasure and an address change alike, where a path names the address. */
    admin_address: "Diese Adresse gehört zur Verwaltung.",
    /** An erasure, by an administrator who is not the owner, of the address a holder's pending change moves to. */
    foreign_address_change: `Ein ${GRANT} wechselt zu dieser Adresse, löschen kann nur die ${ownerTier}.`,
    /** An address change's start, for an address holding no record. */
    address_change_nothing: COPY.shared.nothingAtAddress,
    /** The new address another person stands at, a pupil, an entry or a grant, on the re-send, which holds no box. */
    address_change_taken: "Die neue Adresse ist schon vergeben.",
    /** A venue retired while matches still to come are booked there, named by their numbers so they can be moved first. */
    spielort_still_booked: ({ spiel_nrs }: FLRefusedField["ctx"]) =>
      Array.isArray(spiel_nrs) && spiel_nrs.length > 0 ? `Der Spielort ist noch für ${spieleNamed(spiel_nrs)} gebucht.` : undefined,
    /** A referee retired while matches still to come name them, by the matches' numbers. */
    schiedsrichter_still_assigned: ({ spiel_nrs }: FLRefusedField["ctx"]) =>
      Array.isArray(spiel_nrs) && spiel_nrs.length > 0 ? `Die Person ist noch für ${spieleNamed(spiel_nrs)} eingeteilt.` : undefined,
    /** A club the form or the acceptance picked that already stands in the season. */
    bewerbung_picked_team_already_entered: "Diese Schule spielt in dieser Saison schon mit.",
    /** An application whose school's details make no club the club's own form would take, which a page read again does not show. */
    bewerbung_schule_unusable: "Die Angaben der Schule ergeben kein Team.",
    /**
     * A seat write or a fresh link for a seat with no entry: one erased at its person's request, which a signatory's row
     * marks „Gelöscht“, or a Trainer's nobody was named for, whose row marks nothing.
     */
    bewerbung_seat_erased: "Dieser Sitz ist gelöscht.",
    /**
     * A club retired since the page offering its entry was read: an application's acceptance, a club entered into the
     * season, or the incoming club of a replacement.
     */
    team_retired: "Das Team ist stillgelegt.",
    /** A reactivated squad row past the season's cap, and an admission into a squad that filled meanwhile. */
    kader_full: "Der Kader ist voll.",
    /** An admission of a pupil a squad of the season holds already. */
    registrierung_already_in_kader: "Die Person steht schon in einem Kader.",
    /** An admission whose registered Stufe the season stopped offering after the pupil registered. */
    registrierung_stufe_not_allowed: "Diese Stufe ist in dieser Saison nicht zugelassen.",
    /** A proposed day that has gone by: on the club's decline, and on „Übernehmen“, which would move the fixture into it. */
    ansetzung_vorschlag_past: "Der vorgeschlagene Tag ist vorbei.",
    /** A club's decline proposing the day and hour the fixture holds. */
    ansetzung_vorschlag_unchanged: "Das ist der angesetzte Termin.",
    // A season's rules, a fact the person reads off the season editor itself. An act the read locks says its lock as its
    // tooltip instead, so a press on a page read before the lock reads the stale-page line.
    rules_bracket_impossible: ADMIN_COPY.saison.bracketImpossible,
    eligibility_disqualified: DISQUALIFIED,
    /**
     * A save after which the bracket would field one club in two matches of one matchday, a club picked by hand
     * standing where the bracket's own wiring leads it too: the same save answers the same, the page being current.
     */
    spieltag_occupied_by_the_resolution: "Ein Team spielt dann zweimal an diesem Spieltag.",
    /** A save changing who plays a later match that was played already, named by its number. */
    later_result_stands: ({ spiel_nrs }: FLRefusedField["ctx"]) =>
      Array.isArray(spiel_nrs) && spiel_nrs.length > 0
        ? `Lösch erst ${spiel_nrs.length === 1 ? "das Ergebnis" : "die Ergebnisse"} von ${spieleNamed(spiel_nrs)}.`
        : undefined,
    /** An upload the backend cannot read, which no browser running this page sends. */
    photo_unreadable: COPY.shared.failure.unexpected,
    spiel_photos_full: ({ max }: FLRefusedField["ctx"]) => (typeof max === "number" ? ADMIN_COPY.spiel.photosMax(max) : undefined),
  } satisfies Partial<Record<Code, RefusalSentence | Readonly<Record<string, RefusalSentence>>>>,

  /**
   * A rule's sentence on the status line, by the kind the backend refuses a payload with (`fields[].kind`), for a
   * rule a person can break that no field pattern words: placed as `refusalLine` places a code. Every rule a pattern
   * words is worded by its field pattern.
   */
  ruleLine: {
    elfmeterschiessen_without_winner: "Das Elfmeterschießen hat keinen Sieger.",
  } satisfies Partial<Record<Rule, string>>,

  /**
   * What an act's server action answers on its own, beside the refusals the catalogue words by their code: a refusal
   * of its own check, or a note on an act done in part, by the act's record.
   */
  actAnswer: {
    /** The erasure's note, the account undeleted or unknown: the form keeps the address, so its „Löschen“ retries. */
    erasurePartial: "Die Daten sind gelöscht, das Konto vielleicht nicht.",
    withdrawal: {
      noneChosen: "Kein Widerruf gewählt.",
      /** No record at the address grants a ticked choice, none at all included. */
      nothingGranted: "Unter dieser Adresse ist nichts davon erteilt.",
    },
  },

  /** The image a shared link's preview shows, by its alt, which a screen reader reads in the preview's place. */
  shareImage: {
    alt: `${COPY.brand.name}, die Fußballliga der Frankfurter Oberstufen: der Pokal über dem Schriftzug`,
  },

  /**
   * What is open, in one set of words wherever open work is listed: the cards by the names the read serves them under,
   * and each row's line by the kind of open work.
   */
  overview: {
    card: {
      due: "Heute und überfällig",
      ergebnisse: "Ergebnisse",
      teams: COPY.page.teams,
      dates: DATES,
      bewerbungen: COPY.page.adminBewerbungen,
    } satisfies Record<FLOverviewCardName, string>,
    answerDue: "Antwort heute fällig",
    /** The day the hourly pass first asks a party not yet asked about the match as it stands, by the mail's name. */
    requestOn: (day: CalendarDay) => `${MAIL_NAME.request} ${COPY.shared.onDay(day)}`,
    /** A party of a fixture the league has not yet asked about its date. */
    notAsked: "Noch nicht angefragt",
    /** What a fixture lacks, by its own word: „Termin“, or the label its box carries in the match editor. */
    missing,
    spielbericht: {
      proposed: "Spielbericht nicht übernommen",
      differing: "Spielbericht weicht vom Ergebnis ab",
      sides_changed: "Spielbericht nennt andere Teams",
    } satisfies Record<FLSpielberichtOpenState, string>,
    /** A club's proposed date and hour, as a match row writes them; a club the fixture no longer fields is not named. */
    vorschlag: (when: Copy, team: Words | null) => (team === null ? `Schlägt ${when} vor` : `${textOf(team)} schlägt ${when} vor`),
    /** What a match will cost the club, as its row asks for the answer; at least so much while no referee is booked, whose fee adds to it. */
    costs: (total: number, isSettled: boolean) => (isSettled ? `Kosten ${formatEuro(total)}` : `Kosten mindestens ${formatEuro(total)}`),
    /** A count short of all names no noun: it counts seats, and one person may hold two. */
    seatsConfirmed: (confirmed: number, seats: number) =>
      confirmed === seats ? "Alle Kontaktpersonen bestätigt" : `${COPY.shared.ofTotal(confirmed, seats)} bestätigt`,
    kaderReleased: (released: number, size: number) => `${COPY.shared.ofTotal(released, size)} freigegeben`,
    /**
     * A fault of the bracket or of a fixture's bookings, by its reason: what the administrator can change says which,
     * while every fault in the bracket's wiring, which nobody repairs from a screen, says only that the bracket is faulty.
     */
    fault: {
      gruppe_too_small: (gruppe: string, platz: number) => `${gruppeName(gruppe)} hat keinen ${platzName(platz)}`,
      tie_unresolved: (gruppe: string, platz: number) =>
        `Gleichstand um den ${platzName(platz)} der ${gruppeName(gruppe)}, trag das Team nach dem Los ein`,
      wiring: `${COPY.shared.kOBaum} fehlerhaft`,
      /** A played match an earlier result or an exit, changed since, would give to another club. */
      result_stands: `Laut ${COPY.shared.kOBaum} spielt hier ein anderes Team`,
      /** The club, and its exit as the club's exit note heads it. */
      departed_occupant: (team: Words, austritt: Copy) => lineOf([textOf(team), austritt]),
      fielded_twice: (team: Words) => `${textOf(team)} zweimal an diesem Spieltag`,
      /** By the booking's object, „Spielort“ or „Schiedsrichter“. */
      retired_booking: (booking: Copy) => `${booking} stillgelegt`,
      double_booked: { spielort: "Spielort doppelt belegt", schiedsrichter: "Schiedsrichter doppelt eingeteilt" } satisfies Record<
        FLBookingResource,
        string
      >,
    },
    adoptConsequence: "Das Spiel wird verlegt.",
    discardConsequence: "Der Termin bleibt.",
  },

  mail: {
    greeting: "Hallo,",
    buttonLink: "Falls der Knopf nicht geht, öffne diesen Link:",
    /** The Art. 21 DSGVO objection, set apart from the rest as Art. 21 (4) asks, around the league's address. */
    objection: (address: string) => objectionRight({ address }),
    /** What a reader the mail was not meant for does, by the mail's kind. */
    notYou: {
      signIn: "Du hast keinen Code angefordert? Dann ignoriere diese E-Mail.",
      security: "Stimmt das nicht? Dann antworte sofort auf diese E-Mail.",
      firstContact: "Du weißt nichts davon? Dann antworte auf diese E-Mail, und wir löschen deine Angaben.",
    },

    linkValidFor: (hours: number) => `Der Link gilt ${boundBy(formatNumber(hours), "Stunden")}.`,

    /**
     * The fixture mails: a club asked to confirm a fixture's slot, a referee booked onto it, and the word of what became
     * of either. Each subject names the day; a sentence's moment is set semibold.
     */
    spiel: {
      /** The mail by the name the notices give it, „Anfrage“: a subject naming one answer would pass over the other. */
      requestSubject: (day: CalendarDay) => `${MAIL_NAME.request}: Spiel am ${formatDateLong(day)}`,
      reminderSubject: (day: CalendarDay) => `Erinnerung: ${MAIL_NAME.request} für den ${formatDateLong(day)}`,
      kostenanteilSubject: (day: CalendarDay) => `${MAIL_NAME.kostenanteil}: Spiel am ${formatDateLong(day)}`,
      shareSettled: (spiel: Words) => `Für ${textOf(spiel)} steht der ${MAIL_NAME.kostenanteil} deines Teams fest.`,
      /** The reminder's opening, ahead of the request's ask, which it repeats. */
      noAnswerYet: "Aus deinem Team kam noch keine Antwort.",
      /**
       * Both answers named before the press, as the page offers both, and the two seats giving them, since the Trainer
       * reads the mail too and answers nothing.
       */
      confirmAsk: (team: Words) =>
        `Für ${textOf(team)} sagt die Ansprechperson oder die Stellvertretung den Termin zu oder schlägt einen anderen vor.`,
      answerUntil: (day: string) => ["Die Antwort muss bis zum ", { strong: day }, " da sein."] as const,
      /** Either seat signing for the club answers, and the first answer binds the club. */
      firstAnswerCounts: "Es gilt die erste Antwort aus deinem Team.",
      /** In place of a fee or a new appointment nobody has set. */
      unsettled: "Steht noch nicht fest",
      /** What a club pays for the fixture: the fixed Kostenbeitrag, its Kostenanteil of rent and fee, and their sum. */
      costs: {
        kostenbeitrag: "Kostenbeitrag",
        mietpreis: `Anteil am ${COPY.shared.mietpreis}`,
        payment: `Anteil am ${COPY.shared.payment}`,
        total: "Gesamtbetrag",
        dueOn: "Fällig am",
        /** The site knows no payment, so a request asking again, and a share a save changed, say that one made counts. */
        paidCounts: "Schon Gezahltes wird angerechnet.",
        /** The league's account, from the host's settings: the request and the changed share's mail name whom to pay. */
        transferTo: "Überweisung an",
        account: (iban: string) => `${VEREIN_NAME}, IBAN ${iban}`,
        /** What the transfer names, by the club paying and its match: pupils pay from accounts no club's name stands on. */
        reference: "Verwendungszweck",
        referenceOf: (team: Words, spielNr: number) => `${textOf(team)}, ${COPY.spielplan.number(spielNr)}`,
      },

      /** A move, by the day the fixture moved to, or by the day it stood on where it holds no new one yet or lost its ground alone. */
      movedSubject: (day: CalendarDay) => `${MAIL_NAME.moved}: Spiel auf den ${formatDateLong(day)}`,
      movedFromSubject: (day: CalendarDay) => `${MAIL_NAME.moved}: Spiel am ${formatDateLong(day)}`,
      /** A move within its day, by the hour it moved to. */
      movedTimeSubject: (day: CalendarDay, time: TimeOfDay) => `${MAIL_NAME.moved}: Spiel am ${formatDateLong(day)} auf ${formatTime(time)}`,
      /** A change of the ground alone, by the day the fixture keeps. */
      newSpielortSubject: (day: CalendarDay) => `${MAIL_NAME.newSpielort}: Spiel am ${formatDateLong(day)}`,
      /** The ground's row where it is another than the one last told. */
      newSpielort: MAIL_NAME.newSpielort,
      moved: (spiel: Words) => `${textOf(spiel)} ist verlegt.`,
      /** A new pairing at the slot the fixture keeps, by the new pairing: the change a club or a referee is told of. */
      newPaarung: (spiel: Words) => `Am selben Termin spielt jetzt ${textOf(spiel)}.`,
      /** The moment a move left, where the move also changed the sides: the pairing that slot held, then the moment. */
      previousPaarung: (spiel: Words, moment: string) => `${textOf(spiel)}, ${moment}`,
      /** A club taken off a fixture it was asked about, around the moment it was asked about. */
      voidSubject: (day: CalendarDay) => `Nicht mehr angefragt: Spiel am ${formatDateLong(day)}`,
      void: (spiel: Words, moment: string) => [`Die Anfrage zu ${textOf(spiel)} am `, { strong: moment }, " gilt nicht mehr."] as const,

      /**
       * A match that will not be played, by its event in the word the match page names it by, around its moment: a
       * no-show names the side that stayed away.
       */
      cancelled: {
        ausgefallen: {
          subject: (day: CalendarDay) => `${COPY.spielplan.sonderereignis.ausgefallen}: Spiel am ${formatDateLong(day)}`,
          lead: (spiel: Words, moment: string) => [`${textOf(spiel)} am `, { strong: moment }, " fällt aus."] as const,
        },
        annulliert: {
          subject: (day: CalendarDay) => `${COPY.spielplan.sonderereignis.annulliert}: Spiel am ${formatDateLong(day)}`,
          lead: (spiel: Words, moment: string) => [`${textOf(spiel)} am `, { strong: moment }, " ist annulliert."] as const,
        },
        nichtantreten: {
          subject: (day: CalendarDay) => `${COPY.spielplan.sonderereignis.nichtantretenChip}: Spiel am ${formatDateLong(day)}`,
          lead: (team: Words, moment: string) => [`${textOf(team)} tritt zum Spiel am `, { strong: moment }, " nicht an."] as const,
        },
      },

      /** A call-off lifted, to each party the call-off told, at its address as it stands, around the moment the match is set for. */
      reinstatedSubject: (day: CalendarDay) => `${MAIL_NAME.reinstated}: Spiel am ${formatDateLong(day)}`,
      reinstated: (spiel: Words, moment: string) => [`${textOf(spiel)} am `, { strong: moment }, " findet doch statt."] as const,

      /** The referee's Einteilung, which they answer on their own Übersicht, signed in. */
      bookedSubject: (day: CalendarDay) => `${MAIL_NAME.booked}: Spiel am ${formatDateLong(day)}`,
      booked: (spiel: Words) => `Du pfeifst ${textOf(spiel)}.`,
      /**
       * The decline in the word its button and its chip carry, „Ablehnen“ and „Abgelehnt“; no deadline day, since the
       * backend takes an answer until the match starts.
       */
      sayYesOrNo: "Sag bis zum Spielbeginn zu oder lehne ab.",
      /** A referee taken off a fixture, around the moment they were booked for. */
      unbookedSubject: (day: CalendarDay) => `${MAIL_NAME.unbooked}: Spiel am ${formatDateLong(day)}`,
      unbooked: (spiel: Words, moment: string) => [`Du pfeifst ${textOf(spiel)} am `, { strong: moment }, " nicht mehr."] as const,

      /** A club's proposal the league discarded, around the moment that stands. */
      keptSubject: (day: CalendarDay) => `${COPY.shared.state.kept}: Spiel am ${formatDateLong(day)}`,
      kept: (spiel: Words, moment: string) => [`${textOf(spiel)} bleibt am `, { strong: moment }, "."] as const,

      /**
       * A played match the league declared lost for a side, to both its clubs, in the rules' verb: the subject names the
       * match by its number and the club it counts for last, as a cut subject keeps what it is about.
       */
      awardedSubject: (spielNr: number, team: string) => `${spieleNamed([spielNr])} wird für ${team} gewertet`,
      awarded: (spiel: Words, team: string) => [`Die Liga hat ${textOf(spiel)} für `, { strong: team }, " gewertet."] as const,
      /** A match row's label, with its year as every other mail's date has it; undated, what is still to settle. */
      when: (day: CalendarDay | null, time: TimeOfDay | null) =>
        day === null ? COPY.spielplan.when(null, null) : time === null ? formatDateLong(day) : formatDayAndTime(day, time),
    },

    /**
     * The one reminder a team's confirmed seats get while a match's line-up is missing, on the fixture reminder's
     * pattern: the match's block between its two sentences.
     */
    aufstellung: {
      reminderSubject: (day: CalendarDay) => `Erinnerung: Aufstellung für den ${formatDateLong(day)}`,
      missing: (team: Words) => `Die Aufstellung von ${textOf(team)} fehlt noch.`,
      dueUntil: (moment: string) => ["Trag sie bis zum ", { strong: moment }, " ein."] as const,
    },

    /** The one reminder a match's referee gets while its report is missing, its block under the one sentence. */
    bericht: {
      reminderSubject: (day: CalendarDay) => `Erinnerung: Spielbericht vom ${formatDateLong(day)}`,
      missing: (spiel: Words) => `Der Spielbericht zu ${textOf(spiel)} fehlt noch.`,
      toSpielbericht: "Zum Spielbericht",
    },

    /** A club's leaving the season, as its opponents and its own seats and pupils are told it. */
    austrittNotice: {
      /** The team named last, as a name runs to 60 characters and a cut subject keeps what it is about. */
      subject: (team: string) => `Ausgeschieden: ${team}`,
      lead: (team: string, saison: string) => [{ strong: team }, ` ist aus der ${COPY.shared.saisonNameBound(saison)} ausgeschieden.`] as const,
      /** Under the opponents' list: the drawn matches stay, as the league may record a walkover by hand. */
      probablyNotPlayed: (count: number) =>
        count === 1 ? "Dieses Spiel findet voraussichtlich nicht statt." : "Diese Spiele finden voraussichtlich nicht statt.",
      /** To the club's own seats and pupils, a pupil still waiting for their admission among them. */
      registrierungenDeleted: "Offene Registrierungen für das Team sind damit gelöscht.",
    },

    /**
     * The guide of the reader's role, around its address, in every first mail to a contact, a pupil or a referee and in
     * the registration link's.
     */
    guide: (url: string) => ["Wie alles abläuft, steht im Leitfaden: ", { url }] as const,

    /**
     * An application's mails. A link mail names no submitter, the form recording none, and no school, which anyone sending
     * the form types. A lead sets the name it holds semibold.
     */
    bewerbung: {
      /** Around its day, as `entryConfirmation.mailDeadline`. */
      deadline: (day: string) => bewerbungDeadline(day),
      registeredAs: "Eingetragen als",
      /**
       * A seat's link mail, and the fresh link „Sitz bearbeiten“ mails. It opens on its page's opening,
       * `kontaktConfirmation.opening.named`, as every confirmation mail does.
       */
      link: {
        subject: (saison: string) => `${COPY.page.entryConfirmation}: ${COPY.shared.saisonName(saison)}`,
      },
      reminder: {
        subject: (saison: string) => `Erinnerung: Eintrag für die ${COPY.shared.saisonName(saison)}`,
      },
      zusage: {
        subject: (saison: string) => `${MAIL_NAME.zusage} für die ${COPY.shared.saisonName(saison)}`,
        /** The first sentence, the preview, opening on the club's name; the welcome stands apart from it. */
        lead: (team: string, saison: string) => [{ strong: team }, ` spielt in der ${COPY.shared.saisonNameBound(saison)}.`] as const,
        welcome: "Herzlich willkommen.",
        /** The facts row of the season's first day, in the season editor's word: „Anpfiff“ is its opening match's. */
        start: COPY.shared.start,
        signIn: "Melde dich mit dieser Adresse an, dort findest du dein Team.",
      },
      absage: {
        subject: (saison: string) => `${MAIL_NAME.absage} für die ${COPY.shared.saisonName(saison)}`,
        lead: (team: string, saison: string) =>
          ["Danke für die Bewerbung von ", { strong: team }, ` für die ${COPY.shared.saisonNameBound(saison)}.`] as const,
        /** True of a `Dublette` too, whose club the season takes through its other application. */
        decision: "Diese Bewerbung können wir nicht annehmen.",
      },
      erasure: {
        subject: (saison: string) => `Bewerbung für die ${COPY.shared.saisonName(saison)} gelöscht`,
      },
      objection: {
        subject: (saison: string) => `${MAIL_NAME.objection}: ${COPY.shared.saisonName(saison)}`,
        lead: (seat: string) => ["Die Person, die als ", { strong: seat }, " eingetragen ist, hat widersprochen."] as const,
        replace: "Soll eine andere Person übernehmen, antworte auf diese E-Mail.",
        /** Around the last day it stands, the deletion coming once that day has passed. */
        until: (day: string) => ["Sonst löschen wir die Bewerbung nach dem ", { strong: day }, "."] as const,
        /** In place of it where a Trainer alone declined. */
        stands: "Sonst bleibt die Bewerbung ohne diesen Eintrag bestehen.",
      },
    },

    /** A seat on a team's season: its sentences are the confirmation page's, `kontaktConfirmation`. */
    kontakt: {
      subject: (team: string) => `${COPY.page.entryConfirmation}: ${team}`,
    },

    /** The sign-in code: no button, since a link carrying the code would sign in whoever opened a forwarded mail. */
    signInCode: {
      subject: SIGN_IN_SUBJECT,
      lead: "Mit diesem Code meldest du dich an:",
      validity: (minutes: number) => `Er gilt ${boundBy(formatNumber(minutes), "Minuten")} und nur einmal.`,
      /** Around the host the code is typed on, set semibold. */
      onlyHere: (host: string) => ["Gib ihn nur auf ", { strong: host }, " ein."] as const,
    },

    /** The code of a person's own address change, to the address on file and then to the new one. */
    addressCode: {
      previous: {
        subject: "Code zum Ändern deiner Adresse",
        lead: "Für dein Konto soll eine neue E-Mail-Adresse gelten. Mit diesem Code stimmst du zu:",
      },
      new: {
        subject: "Code für deine neue Adresse",
        lead: "Mit diesem Code gilt diese Adresse künftig für dein Konto:",
      },
    },

    /** A passkey set up or deleted, around the moment, set semibold. */
    passkeyAdded: {
      subject: MAIL_NAME.passkeyAdded,
      lead: (moment: string) => ["Am ", { strong: moment }, " wurde in deinem Konto ein Passkey eingerichtet."] as const,
    },
    passkeyRemoved: {
      subject: MAIL_NAME.passkeyErased,
      lead: (moment: string) => ["Am ", { strong: moment }, " wurde in deinem Konto ein Passkey gelöscht."] as const,
    },

    /** The deletion link: the subject and the button are the act's own words, `COPY.page.accountErasure`. */
    erasureLink: {
      lead: "Du hast angefordert, dein Konto zu löschen.",
    },

    /** An administrator's address change for a lost mailbox: the two mails of its start and the two notices of its end. */
    addressChange: {
      /** To the replaced address, around the moment, set semibold. */
      effective: {
        subject: MAIL_NAME.addressChanged,
        lead: (moment: string) => ["Seit ", { strong: moment }, " gilt für dein Konto eine neue E-Mail-Adresse."] as const,
      },
      /** To the new address, whose confirmed change did not take effect: never why, since its holder may be a stranger. */
      discarded: { subject: MAIL_NAME.addressUnchanged, lead: "Für dein Konto gilt weiter die bisherige Adresse." },
      administrator: {
        lead: "Die Verwaltung hat diese E-Mail-Adresse für ein Konto eingetragen.",
        noticeSubject: "Deine E-Mail-Adresse soll sich ändern",
        noticeLead: "Die Verwaltung hat eine neue E-Mail-Adresse für dich eingetragen.",
        /** Its wait, to the address on file and on the administration's question alike, neither of whom confirms. */
        waits: (wait: Wait) => `Die Änderung gilt erst ${waitWords(wait).span}, nachdem die neue Adresse sie bestätigt hat.`,
        noticeStop: "Bis dahin kannst du die Änderung stoppen.",
      },
    },

    /** A ban's notice, the one record its reader ever gets, which the shell's objection closes. */
    ban: {
      subject: "Deine E-Mail-Adresse ist gesperrt",
      lead: "Die Verwaltung hat deine E-Mail-Adresse gesperrt.",
      effect: "Mit ihr kannst du dich nicht anmelden und bekommst keine E-Mails der Liga.",
      ends: (day: string) => `Die Sperre endet am ${day} von selbst.`,
    },

    /** The notice to every holder and the person named, by what changed. */
    grant: {
      subject: {
        granted: "Neuer Zugang zur Verwaltung",
        handover: `Übergabe der ${ownerTier}`,
        address: "Neue Adresse in der Verwaltung",
        revoked: "Zugang zur Verwaltung beendet",
        withdrawn: "Angekündigte Änderung zurückgezogen",
        /** An announced address change taking effect: a removal and a handover are complete at once, and an addition's wait ends unsaid. */
        addressCompleted: "Neue Adresse in der Verwaltung gilt jetzt",
      } satisfies Record<FLGrantChange | "withdrawn" | "addressCompleted", string>,
      lead: {
        granted: (address: string) => `${address} bekommt Zugang zur Verwaltung.`,
        handover: (address: string) => `${address} leitet jetzt die Verwaltung.`,
        address: (previous: string, next: string) => `${previous} wechselt zu ${next}.`,
        revoked: (address: string) => `${address} hat keinen Zugang zur Verwaltung mehr.`,
        withdrawn: {
          granted: (address: string) => `${address} bekommt keinen Zugang zur Verwaltung.`,
          address: (previous: string, next: string) => `${previous} wechselt nicht zu ${next}.`,
          /** The same, where the new address is erased. */
          addressKept: (previous: string) => `${previous} bleibt unverändert.`,
        },
        addressCompleted: (previous: string, next: string) => `${previous} ist jetzt zu ${next} gewechselt.`,
        /** The same, to the person the notice is about. */
        concerned: {
          granted: "Du bekommst Zugang zur Verwaltung.",
          handover: "Du leitest jetzt die Verwaltung.",
          address: (next: string) => `Deine Adresse wechselt zu ${next}.`,
          revoked: COPY.shared.failure.accessGone,
          withdrawn: {
            granted: "Du bekommst keinen Zugang zur Verwaltung.",
            address: COPY.shared.addressChange.previousStays,
          },
          addressCompleted: (next: string) => `Deine Adresse ist jetzt zu ${next} gewechselt.`,
        },
      },
      effectiveFrom: (moment: string) => `Die Änderung gilt ab ${formatInstant(moment)}.`,
      /** The same to the person added, whose sign-in may bring no code before then. */
      opensFrom: (moment: string) => `Du kannst die Verwaltung ab ${formatInstant(moment)} öffnen.`,
      /** The controller's instruction a newly added administrator works under (Art. 29 and 32(4) DSGVO). */
      instruction: "Nutze die Daten der Verwaltung nur für Aufgaben der Liga.",
      button: "Zur Verwaltung",
      /** An erased person's address, in the subject's place. */
      unnamedAddress: "Eine nicht genannte Adresse",
      /** An erased new address, after „zu“. */
      unnamedNewAddress: "einer nicht genannten Adresse",
    },

    /**
     * Every holder's word that a person ended a consent a holder carries out by hand, or that their data was erased while
     * one stood.
     */
    withdrawalNotice: {
      subject: (name: string) => `${ADMIN_COPY.withdrawal.object}: ${name}`,
      erasedSubject: (name: string) => `Konto gelöscht: ${name}`,
      /** Over the rows that find the person in a group or a squad. */
      factsTitle: ADMIN_COPY.spieler.person,
      lead: (name: string, withdrawn: readonly FLWithdrawalNoticeChoice[], seat: FLWithdrawalNoticeSeat | null, asSchiedsrichter: boolean) => {
        // By commas alone, since „Fotos und Videos“ holds an „und“ of its own.
        const consents = withdrawn.map((choice) => ADMIN_COPY.einwilligung.choice[choice]).join(", ");
        const club = seat === null ? "" : ` für ${seat.team} in der ${COPY.shared.saisonNameBound(seat.saison_id)}`;
        const where = asSchiedsrichter ? " als Schiedsrichterin oder Schiedsrichter" : club;

        return [{ strong: name }, ` hat${where} widerrufen: ${consents}.`] as const;
      },
      /** What the holder does, one sentence per consent withdrawn. */
      act: {
        whatsapp: "Schreib der Person nicht mehr über WhatsApp und entferne sie aus allen WhatsApp-Gruppen der Liga.",
        website_media: "Entferne die Fotos, Videos und Interviews von der Website.",
        instagram_name: "Entferne den Namen von Instagram.",
        instagram_media: "Entferne die Fotos, Videos und Interviews von Instagram.",
      } satisfies Record<FLWithdrawalNoticeChoice, string>,
      /** In place of `act.whatsapp` where another entry of the person still allows WhatsApp. */
      whatsappElsewhere:
        "Entferne die Person nur aus den WhatsApp-Gruppen, in denen sie wegen des widerrufenen Eintrags ist. Ein anderer Eintrag von ihr erlaubt WhatsApp weiterhin.",
      /** The day the administrators commit to carrying it out by, one month on, around that day set semibold. */
      deadline: (day: string) => ["Erledige alles bis zum ", { strong: day }, "."] as const,
    },

    /** To the person who reported a picture, a photo and a logo alike „Bild“. */
    report: {
      stage: {
        received: { subject: "Deine Meldung ist eingegangen", text: "Wir prüfen deine Meldung." },
        removed: { subject: "Deine Meldung: Bild entfernt", text: "Wir haben das gemeldete Bild entfernt." },
        kept: {
          subject: "Deine Meldung: Bild bleibt",
          text: "Wir haben das Bild geprüft. Der gemeldete Grund trifft nicht zu, es bleibt.",
        },
      } satisfies Record<FLReportData["stage"], { subject: string; text: string }>,
      /** The redress a decision names, the removal's too: the authority and the courts by Art. 12(4) DSGVO. */
      closing:
        "Bist du anderer Meinung, antworte auf diese E-Mail. Du kannst dich auch bei der Datenschutzaufsicht beschweren oder vor Gericht gehen.",
    },

    /** The owner's word of a reported picture, which its page alone shows. */
    reportNotice: {
      subject: MAIL_NAME.reported,
      text: (reason: FLReportReason) => `${COPY.shared.reason}: ${COPY.shared.pictureReason[reason]}`,
    },

    /** To the person of a removed own photo, or a removed logo's contact seats. */
    pictureRemoved: {
      object: { photo: "dein Foto", logo: "das Logo deines Teams" } satisfies Record<FLPictureRemovedData["object"], string>,
      subject: (object: Copy) => `Wir haben ${object} entfernt`,
      text: (object: Copy) => `Wir haben ${object} entfernt, weil es gegen unsere Nutzungsbedingungen verstößt.`,
    },

    /**
     * The one notice of a deletion: an account's, which reads the deletion box's own sentence, or an application's that
     * did not come about, to each seat that confirmed.
     */
    deletion: {
      bewerbung: {
        // True of a lapse and of an application undecided at its season's start alike.
        lead: (saison: string) => `Die Bewerbung für die ${COPY.shared.saisonNameBound(saison)} kam nicht zustande.`,
      },
    },

    /**
     * A team's registration link, to a confirmed contact seat. It names no validity: the link opens a registration only
     * while its season takes them, which can start or pause after the mail.
     */
    invitation: {
      subject: (team: string) => `${ADMIN_COPY.team.registrierungLink}: ${team}`,
      passOn: (saison: string, team: string) =>
        `Gib diesen Link an alle weiter, die in der ${COPY.shared.saisonNameBound(saison)} für ${team} spielen.`,
      /** The registration window's last day, which the pupils the link goes to have to meet. */
      endsOn: (day: string) => ["Die Registrierung endet am ", { strong: day }, "."] as const,
      /** The two seats that admit, by name, since every seat reads it: named as the team, each would wait for another. */
      admission: `Hat sich jemand registriert, nimmt die Ansprechperson oder die Stellvertretung die Person in den Kader auf: auf der Website anmelden und „${COPY.page.registrierungen}“ öffnen.`,
      /** A link replacing one the seat was mailed, which opens nothing since. */
      replaced: COPY.team.linkVoidConsequence,
    },

    /**
     * A pupil's registration: its confirmation link, a first contact, whose lead and whose deadline by a day are the
     * confirmation page's own sentences (`registrierungConfirmation`), and the team's decline, a notice.
     */
    registrierung: {
      confirmation: {
        subject: (team: string) => `${COPY.page.registrierungConfirmation}: ${team}`,
        /** The page's deadline, around its day. */
        deadline: (day: string) => registrierungDeadline(day),
      },
      reminder: {
        subject: (team: string) => `Offene Registrierungen: ${team}`,
        waiting: (team: string, count: number) =>
          count === 1
            ? `Eine Person hat sich für ${team} registriert und wartet auf deine Antwort.`
            : `${formatNumber(count)} Personen haben sich für ${team} registriert und warten auf deine Antwort.`,
        act: "Nimm sie in den Kader auf oder lehne ab.",
      },
      absage: {
        subject: (team: string) => `${ADMIN_COPY.actionLog.action["registrierung.declined"]}: ${team}`,
        /** The lead opens on the team's name, set semibold. */
        lead: (team: string, saison: string) =>
          [{ strong: team }, ` hat deine Registrierung für die ${COPY.shared.saisonNameBound(saison)} abgelehnt.`] as const,
        askTeam: "Fragen dazu beantwortet dein Team.",
        /** In `askTeam`'s place where the team answered that the address is another person's. */
        otherPerson: "Unter dieser Adresse steht schon eine andere Person.",
        registerAgain: "Registriere dich mit deiner eigenen Adresse neu.",
      },
    },

    /**
     * A pupil's own place in a team's squad, as an admission, a return or a removal leaves it: a fact with no actor, since
     * the league brings a pupil back and takes one out as well as the team.
     */
    kader: {
      subject: {
        kader_admitted: (team: string) => `${COPY.shared.toast.done.admit}: ${team}`,
        kader_retired: (team: string) => `${COPY.kader.deregistered}: ${team}`,
      },
      lead: {
        kader_admitted: (team: string, saison: string) =>
          ["Du stehst jetzt im Kader von ", { strong: team }, ` in der ${COPY.shared.saisonNameBound(saison)}.`] as const,
        kader_retired: (team: string, saison: string) =>
          ["Du stehst nicht mehr im Kader von ", { strong: team }, ` in der ${COPY.shared.saisonNameBound(saison)}.`] as const,
      },
      /** After an admission the league has not released yet; the release itself is mailed to the team alone. */
      awaitsRelease: "Spielen darfst du erst mit der Freigabe der Liga. Dein Team erfährt sie.",
    },

    /** The league's release of a squad's waiting pupils, to each confirmed seat of the team, by how many it took. */
    kaderRelease: {
      /** True of one pupil's release and of a whole squad's. */
      subject: (team: string) => `${ADMIN_COPY.actionLog.action["spieler.released"]}: ${team}`,
      lead: (count: number, team: string, saison: string) =>
        [
          `Wir haben ${count === 1 ? "1\u00A0Person" : boundBy(formatNumber(count), "Personen")} im Kader von `,
          { strong: team },
          ` in der ${COPY.shared.saisonNameBound(saison)} freigegeben.`,
        ] as const,
    },
  },

  adminMails: {
    occasion: "Anlass",
    recipients: "Empfänger",
    case: "Fall",
    /** In every Funktion's place, so a ban's mail never reads as sent to everyone. */
    person: PERSON_ONLY,
    /** A case's own label, under `cases`, stands only where its subject and its lead both match another case's. */
    kind: {
      spiel_request: { name: MAIL_NAME.request, occasion: BEFORE_SPIEL },
      spiel_reminder: { name: "Erinnerung an die Anfrage" },
      spiel_kostenanteil: {
        name: MAIL_NAME.kostenanteil,
        occasion: `Wenn sich der ${MAIL_NAME.kostenanteil} nach der Anfrage ändert`,
      },
      spiel_einteilung: { name: MAIL_NAME.booked, occasion: BEFORE_SPIEL },
      spiel_moved: { name: MAIL_NAME.moved },
      spiel_cancelled: { name: "Ausgefallen oder annulliert" },
      spiel_reinstated: { name: MAIL_NAME.reinstated },
      spiel_einteilung_lifted: { name: MAIL_NAME.unbooked },
      spiel_vorschlag_discarded: { name: COPY.shared.state.kept },
      aufstellung_reminder: { name: "Erinnerung an die Aufstellung" },
      bericht_reminder: { name: "Erinnerung an den Spielbericht" },
      spiel_awarded: { name: COPY.spielplan.sonderereignis.spielverlust },
      schiedsrichter_confirmation: { name: "Eintrag als Schiedsrichter" },
      bewerbung_confirmation: { name: "Eintrag in der Bewerbung" },
      bewerbung_reminder: { name: "Erinnerung an den Eintrag" },
      bewerbung_objection: { name: MAIL_NAME.objection },
      bewerbung_zusage: { name: MAIL_NAME.zusage },
      bewerbung_absage: { name: MAIL_NAME.absage },
      kontakt_confirmation: { name: "Eintrag im Team" },
      invitation: { name: ADMIN_COPY.team.registrierungLink, cases: { replaced: COPY.team.linkVoidConsequence } },
      austritt_notice: { name: "Austritt eines Gegners" },
      austritt_departed: { name: "Austritt des eigenen Teams", cases: { replaced: "Vor Saisonbeginn ersetzt" } },
      registrierung_confirmation: { name: COPY.page.registrierungConfirmation },
      registrierung_reminder: { name: "Erinnerung an offene Registrierungen" },
      registrierung_absage: { name: ADMIN_COPY.actionLog.action["registrierung.declined"] },
      kader_admitted: {
        name: ADMIN_COPY.actionLog.action["registrierung.admitted"],
        // An administrator's return of a pupil sends it too, which its name alone does not say.
        occasion: `${ADMIN_COPY.actionLog.action["registrierung.admitted"]} oder ${ADMIN_COPY.actionLog.action["spieler.reactivated"]}`,
      },
      kader_retired: { name: ADMIN_COPY.actionLog.action["spieler.deregistered"] },
      kader_released: { name: ADMIN_COPY.actionLog.action["spieler.released"] },
      sign_in_code: { name: "Anmeldecode" },
      passkey_added: { name: MAIL_NAME.passkeyAdded, recipients: PERSON_ONLY },
      passkey_erased: { name: MAIL_NAME.passkeyErased, recipients: PERSON_ONLY },
      account_erasure: { name: COPY.page.accountErasure },
      deletion_notice: { name: ERASURE },
      address_code: { name: "Code zur Adressänderung", cases: { previous: "An die bisherige Adresse", new: "An die neue Adresse" } },
      address_change_link: { name: COPY.shared.withObject(COPY.shared.emailAddress, "confirm") },
      address_change_notice: { name: "E-Mail-Adresse soll sich ändern" },
      address_change_effective: { name: MAIL_NAME.addressChanged },
      address_change_discarded: { name: MAIL_NAME.addressUnchanged },
      grant: { name: ADMINISTRATION_ACCESS },
      ban: { name: COPY.shared.ban },
      withdrawal_notice: { name: ADMIN_COPY.withdrawal.object },
      report: { name: ADMIN_COPY.report.object },
      report_notice: { name: MAIL_NAME.reported },
      picture_removed: { name: "Bild entfernt" },
    } satisfies Record<MailKind, { name: string; occasion?: string; recipients?: string; cases?: Partial<Record<string, string>> }>,
  },

  /**
   * The two pages a mail opens for the account, the address change's and the deletion's. The address change's two
   * mails open on these pages' questions.
   */
  addressChange: {
    previous: {
      question: "Für dein Konto soll eine neue E-Mail-Adresse gelten.",
      stopped: "Änderung gestoppt",
    },
    new: {
      question: `Diese Adresse soll künftig für ein Konto bei der ${COPY.brand.name} gelten.`,
      waits: (wait: Wait) => `Sie gilt erst ${waitWords(wait).span}, nachdem du sie bestätigt hast.`,
      confirmed: ADDRESS_CONFIRMED,
      confirmedFrom: (day: CalendarDay) => `${ADDRESS_CONFIRMED}, gilt ab ${formatDateLong(day)}`,
    },
    declined: "Änderung abgelehnt",
  },
  accountErasure: {
    question: `${ERASED_FOR_GOOD}.`,
    /** The same where the account holds a squad place, which the erasure ends at once, mid-season too. */
    questionInKader: `${ERASED_FOR_GOOD}, und dein Platz im Kader endet sofort.`,
  },

  /**
   * The landing's sections and the blocks About, Kontakt and the sponsors page share with it, each read by a Server
   * Component.
   */
  landing: {
    /** Its last word breaks at no line's end, the word joiner after its hyphen holding it. */
    tagline: "Die Fußballliga der Frankfurter Abi-\u2060Jahrgänge",
    lead: "Schulen aus ganz Frankfurt spielen 11\u00A0gegen\u00A011 um den Titel. Jedes Spiel bringt Geld für den Abiball.",
    /** The two paragraphs at the head of About: what the league is, then who stands behind a team and who runs it. */
    paragraphs: [
      COPY.brand.description,
      "Hinter jedem Team steht eine ganze Schule, die zu den Spielen kommt und mitfiebert. Ehrenamtliche aus den Jahrgängen organisieren die Liga, von der Bewerbung bis zum Finale.",
    ],
    toBewerbung: "Zur Bewerbung",
    toSpielplan: "Zum Spielplan",
    toSaisons: "Zu den Saisons",

    /** The league's short facts, each written once. */
    about: {
      who: {
        title: "Wer spielt",
        text: "Der Abi-Jahrgang der Schule, in Ausnahmen auch der Jahrgang darunter oder darüber.",
      },
      rules: {
        title: "Die Regeln",
        /**
         * The match's length, and the shoot-out after a level group match where the season the site is on plays one; with
         * no season, the length alone, as a season with draws reads.
         */
        text: (kind: FLSaisonPoints["kind"] | null, spielordnung: TextLink) =>
          [
            `11 gegen 11 über 90\u00A0Minuten${kind === "elfmeterschiessen" ? ", bei Unentschieden mit Elfmeterschießen" : ""}. `,
            ...more(spielordnung),
          ] as const,
      },
      purpose: {
        title: "Wofür",
        /** `online` while the league sells tickets through StubPunch, as every entry about tickets takes it. */
        text: (online: boolean) =>
          `Jedes Team behält seinen Vorverkauf. Die Einnahmen vor Ort teilen sich die beiden Teams je zur Hälfte.${online ? ` Die Einnahmen aus Online-Tickets gehen an den ${VEREIN_NAME}` : ""}`,
      },
      spielorte: { title: COPY.page.adminSpielorte, text: "Kein zentraler Platz. Wo und wann ein Spiel stattfindet, steht im Spielplan." },
      admission: {
        title: "Eintritt",
        text: (online: boolean) =>
          `5\u00A0€, ${online ? "auch online. Im Vorverkauf der Teams" : "im Vorverkauf"} 3 bis 5\u00A0€. Für Mitglieder des ${VEREIN_NAME} frei.`,
      },
      safety: { title: "Sicherheit", text: "Bei den meisten Spielen sind Sanitäter vor Ort." },
    },

    pillars: { eyebrow: "Unser Ziel", title: "Fußball, der den Abiball bezahlt" },

    join: {
      eyebrow: "Bewerbung",
      title: "Der Weg in die Liga",
      apply: {
        title: "Bewerbung abschicken",
        text: "Schule, Stufe, die Kontaktpersonen und die geplante Kadergröße, solange das Fenster offen ist.",
      },
      confirm: {
        title: "Kontaktpersonen bestätigen",
        text: (days: number) =>
          `Jede Kontaktperson bestätigt ihren Eintrag innerhalb von ${boundBy(formatNumber(days), "Tagen")} über einen eigenen Link.`,
      },
      decision: {
        title: "Zusage der Liga",
        text: "Wir prüfen die Bewerbung und sagen zu oder ab. Mit der Zusage ist dein Team Teil der Saison.",
      },
      register: {
        title: "Spieler registrieren",
        text: "Dein Team bekommt einen Link, über den sich die ausgewählten Spieler registrieren. Die Ansprechperson oder die Stellvertretung nimmt sie in den Kader auf, und die Liga gibt sie frei.",
      },
      /** The school's door while a window is open, where the band and the season card carry its date. */
      opened: "Das Bewerbungsfenster ist offen.",
    },

    /**
     * How a season runs: the numbered dotted line, worded so it holds for any number of groups and rounds. Each
     * point's text; its title is the name the season pages give the phase or the match.
     */
    saisonCourse: {
      eyebrow: SPIELBETRIEB,
      title: "So läuft eine Saison",
      gruppenphase: "Die Teams spielen in Gruppen jeder gegen jeden.",
      kORunde: "Wer verliert, scheidet aus.",
      platz3: "Die beiden Verlierer der Halbfinale spielen um Platz 3.",
      finale: "Das Spiel um den Titel.",
    },

    /** The league in four counts, over every season but a planned one. */
    figures: {
      eyebrow: "Statistiken",
      title: "Die Liga in Zahlen",
    },

    /** An age is the bound the code keeps. */
    questions: {
      eyebrow: "Gut zu wissen",
      title: "Häufige Fragen",
      playerAge: {
        question: "Wie alt muss ich sein, um mitzuspielen?",
        answer: (minAge: number) =>
          `Aus datenschutzrechtlichen Gründen musst du mindestens ${boundBy(formatNumber(minAge), "Jahre")} alt sein. Außerdem musst du in der Regel zum Abi-Jahrgang gehören.`,
      },
      joinKader: {
        question: "Wie komme ich in den Kader meines Teams?",
        answer:
          "Ein paar Monate vor der Saison bekommen die Kontaktpersonen deines Teams einen Registrierungslink und leiten ihn an die ausgewählten Spielerinnen und Spieler weiter. Registrierst du dich darüber und bestätigst die Registrierung, kann dich die Ansprechperson oder die Stellvertretung in den Kader aufnehmen. Spielen darfst du, sobald die Liga dich freigibt.",
      },
      kontaktpersonen: {
        question: "Wer kann Kontaktperson sein?",
        answer: (minAge: number) =>
          `Jedes Team hat zwei Kontaktpersonen, auf Wunsch eine dritte: Schülerinnen und Schüler ab ${boundBy(formatNumber(minAge), "Jahren")}, je älter, desto besser. Ansprechperson und Stellvertretung sind zwei verschiedene Personen und unterschreiben den Vertrag mit der Liga, unter 18 mit der Zustimmung der Eltern. Wer das Team trainiert, kann die dritte sein oder zugleich Ansprechperson oder Stellvertretung.`,
      },
      noShow: {
        question: "Was passiert, wenn ein Team nicht antritt?",
        /**
         * The award and the loss's points of the season the site is on, from the side that stayed away; with no season,
         * the scoring alone.
         */
        answer: (forfeit: { awarded: FLSaisonForfeitErgebnis; lossPoints: number } | null) =>
          `Fehlt ein Team ohne anerkannten Grund, kann das Spiel ${
            forfeit === null
              ? ""
              : `mit ${formatErgebnis({ team1: forfeit.awarded.verlierer_tore, team2: forfeit.awarded.sieger_tore })} und ${punkteWith(forfeit.lossPoints)} `
          }gegen das Team gewertet werden. Dazu kann eine Geldstrafe kommen. Über sie entscheidet der Disziplinarausschuss nach dem Vertrag.`,
      },
      schiedsrichter: {
        question: "Kann ich Spiele pfeifen?",
        answer: (minAge: number) =>
          `Grundsätzlich darf jede Person pfeifen, die mindestens ${boundBy(formatNumber(minAge), "Jahre")} alt ist und einen Schiedsrichterschein hat, unter 18 mit der Zustimmung der Eltern. Sie wird dafür wie für ein normales Spiel vergütet. Jedes Team sollte im Laufe der Saison mindestens einmal eine Schiedsrichterin oder einen Schiedsrichter stellen, aber nicht beim eigenen Spiel.`,
      },
      publishedName: {
        question: "Steht mein Name auf der Website?",
        answer:
          "Nur mit deiner Einwilligung. Dann stehen dort dein Vorname und der Anfangsbuchstabe deines Nachnamens, sonst „anonym“. Für Instagram fragen wir dich einzeln.",
      },
      media: {
        question: "Gibt es Fotos von mir?",
        answer:
          "Fotos, Videos und Interviews von dir zeigen wir nur mit deiner Einwilligung, die du für die Website und für Instagram einzeln gibst. Jedes Foto kannst du öffnen und melden.",
      },
      retention: {
        question: "Wie lange speichert die Liga meine Daten?",
        answer: (privacyNotice: TextLink) =>
          [
            "Die Daten aller Spielerinnen und Spieler werden spätestens am 31.\u00A0Dezember des Jahres nach ihrer letzten Saison im Kader gelöscht. Alles Weitere findest du unter „",
            privacyNotice,
            "“.",
          ] as const,
      },
      /** The way on for someone whose old mailbox is gone, which an address change's own lines may not give, around Kontakt's link. */
      lostAddress: {
        question: "Ich komme nicht mehr an meine alte E-Mail-Adresse. Was jetzt?",
        answer: (contact: TextLink) => ["Schreib uns über ", contact, ". Wir tragen deine neue Adresse für dich ein."] as const,
      },
      costs: {
        question: "Was kostet die Teilnahme für ein Team?",
        answer: (kostenbeitrag: number) =>
          `Nimmt dein Team teil, erfährst du bei der Generalversammlung alles im Detail. Eine Teilnahmegebühr gibt es nicht. Für jedes Spiel zahlt dein Team einen Kostenbeitrag von ${formatEuro(kostenbeitrag)} und die Hälfte der Kosten für Platz und Schiedsrichter.`,
      },
      tickets: {
        question: (online: boolean) => (online ? "Wo gibt es Tickets?" : "Wo gibt es Tickets im Vorverkauf?"),
        answer: (online: boolean) =>
          online
            ? "Vor dem Spieltag verkaufen die Teams sie selbst, meist in der Pause auf dem Schulhof. Online findest du sie auf der Seite des Spiels. Am Spieltag gibt es sie auch vor Ort."
            : "Den Vorverkauf übernehmen die Teams selbst, meist in der Pause auf dem Schulhof. Danach gibt es Tickets nur noch am Spieltag.",
      },
      insurance: {
        question: "Bin ich bei den Spielen versichert?",
        answer:
          "Die Spiele sind keine Schulveranstaltung. Die gesetzliche Schülerunfallversicherung gilt voraussichtlich nicht, und die Liga versichert dich nicht. Wir empfehlen eine eigene Unfall- und Haftpflichtversicherung.",
      },
      months: { question: "In welchen Monaten spielt die Liga?", answer: "Ungefähr von März bis September." },
      // The 30 is the league's usual limit, typed, since each season's own setting may differ.
      kaderSize: { question: "Wie groß ist ein Kader?", answer: "Ein Kader hat höchstens 30\u00A0Spielerinnen und Spieler." },
    },

    organisers: {
      eyebrow: "Organisation",
      title: "Wer dahintersteht",
      // The field of an organiser off the board, whose members stand under their office.
      role: {
        website: "Website und Infrastruktur",
        sportliches: "Sportliches",
        organisation: "Organisation",
      },
    },

    /** The eyebrow over the sponsors' section, whose title is the sponsors page's own. */
    sponsors: { eyebrow: "Unterstützung" },

    /** The ways in: the school's while a window is open, and the question's; the heading counts them. */
    doors: {
      eyebrow: "Bei Anliegen",
      title: (withSchool: boolean) => (withSchool ? "Zwei Wege zu uns" : "Wege zu uns"),
      school: { title: "Dein Team will antreten" },
      question: { title: "Du hast eine Frage" },
      support: "Du willst die Liga unterstützen",
    },

    schools: { eyebrow: "Wer dabei ist", title: (saison: string) => `Schulen der ${COPY.shared.saisonName(saison)}` },

    saison: {
      /** The countdown's label, by the opening match's kick-off its figures count to. */
      opening: (when: Copy) => `bis Anpfiff ${when}`,
      /** The same while no kick-off is timed, the figures counting to the season's start. */
      untilStart: LOCK.untilStart,
      /** The join band's sentences: the open window's last day and the season's start. */
      window: (until: CalendarDay, start: Date) => `${windowOpenUntil(until)} ${startsOn(start)}`,
      last: "Zuletzt",
      next: "Als Nächstes",
      platz: platzName,
      /** A place left vacant, its club gone before it was decided or its match naming nobody, beside the dashed open plaque. */
      vacant: "Nicht vergeben",
    },
  },

  notFound: "Seite nicht gefunden",

  /** One paragraph of a confirmation page, its sentences in reading order. */
  paragraph: (...sentences: Copy[]) => sentences.join(" "),

  /** The areas under `/area` as a server page alone words them, beside `AREA_COPY`. */
  area: {
    /** Konto's callout for a signed-in person no entry admits to a page, by what stands in the way. */
    noRole: {
      none: "Du bist gerade in keinem Team der Liga eingetragen.",
      /** A contact person or a referee whose own link is unanswered. */
      unconfirmed: "Dein Eintrag ist noch nicht bestätigt.",
      /** A pupil whose confirmed registration waits on the team. */
      notAdmitted: "Dein Team hat dich noch nicht aufgenommen.",
      /** A contact person whose confirmed seat waits on the league's decision on its application. */
      bewerbung: "Über die Bewerbung entscheidet die Liga.",
      /** The same while another seat of that application is unconfirmed. */
      seatsUnconfirmed: "Noch nicht alle Kontaktpersonen haben bestätigt.",
    },
    schiedsrichter: {
      schein: SCHIEDSRICHTERSCHEIN,
      /** Before the kick-off, named by its day and time as the match's row names them (`COPY.spielplan.when`). */
      spielberichtFrom: (when: Copy) => `Spielbericht ab ${when}`,
      /** A fixture another referee is booked onto, or one a club's exit took the booking off, on the list's chip too. */
      unbooked: MAIL_NAME.unbooked,
      /** A finished season's fixture whose report was never written, which its form takes no more of. */
      unreported: "Kein Spielbericht eingetragen",
    },
    pastSaison: (saison: string) => `Die ${COPY.shared.saisonNameBound(saison)} ist abgeschlossen`,
  },

  /** One word for where a season stands: before its start, running, or over once its places are decided. */
  saisonState: { planned: "Geplant", running: "Läuft", decided: "Vorbei" },

  /** The public season pages and the kit's season blocks, drawn on the server alone. */
  saison: {
    gruppe: gruppeName,
    platz3: PLATZ_3,
    labelled: (label: Words, when: Words) => lineOf([textOf(label), textOf(when)]),
    /**
     * Where a club stands, under its name in a match head, linking to its row on the Tabelle; a club that has
     * played no match holds no place yet, and the line names its group alone.
     */
    standing: (platz: number | null, gruppe: string) => lineOf([platz === null ? null : platzName(platz), gruppeName(gruppe)]),
    /** The clubs of a group matchday on none of its matches, under its list, each by its name in the season. */
    byes: (teams: readonly string[]) => `Spielfrei: ${formatList(teams)}`,

    /** A stage card's sentence on the season's Übersicht, which the landing's band reads too where it says the same. */
    stage: {
      /** A planned season, whose clubs the public reads from its activation, on its Teams page too. */
      teamsWithSpielplan: "Die Teams werden mit dem Spielplan benannt.",
      registrierungOpens: "Die Registrierung öffnet mit dem Spielplan.",
      bewerbungClosed: `${BEWERBUNG_CLOSED}.`,
      bewerbungOpensOn: (day: CalendarDay) => `${bewerbungOpensOn(day)}.`,
      registrierungClosed: `${REGISTRIERUNG_CLOSED}.`,
    },

    /** The Tabelle's and the club page's column heads: the short forms on every width. */
    column: {
      platz: PLATZ,
      team: COPY.shared.facts.team,
      spiele: SPIELE_SHORT,
      siege: SIEGE_SHORT,
      siegeElfmeterschiessen: SIEGE_ELFMETERSCHIESSEN,
      niederlagenElfmeterschiessen: NIEDERLAGEN_ELFMETERSCHIESSEN,
      unentschieden: UNENTSCHIEDEN_SHORT,
      niederlagen: NIEDERLAGEN_SHORT,
      /** A phone's one column for the three counts, its figures in green, yellow and red. */
      record: "S-U-N",
      differenz: DIFFERENZ,
      punkte: PUNKTE_SHORT,
      nummer: "Nr.",
    },

    /**
     * The ⓘ after each group's title on the Tabelle, whose green edge marks a place a club holds alone within the qualifier
     * count as the table stands, in a running season too, and whose grey edge marks a shared place, no qualifier.
     */
    tabelle: {
      help: ({ points, tiebreak_order: tiebreak }: Omit<FLTabelleResponse, "gruppen" | "qualifiers_per_gruppe">) =>
        [
          // A shoot-out decides every level group match of a season without draws, so no draw is scored there.
          `${PUNKTE_SHORT}: ${pointsOf(
            points.kind === "unentschieden"
              ? [
                  [SIEGE_SHORT, points.win_points],
                  [UNENTSCHIEDEN_SHORT, points.draw_points],
                  [NIEDERLAGEN_SHORT, points.loss_points],
                ]
              : [
                  [SIEGE_SHORT, points.win_points],
                  [SIEGE_ELFMETERSCHIESSEN, points.elfmeterschiessen_win_points],
                  [NIEDERLAGEN_ELFMETERSCHIESSEN, points.elfmeterschiessen_loss_points],
                  [NIEDERLAGEN_SHORT, points.loss_points],
                ],
          )}`,
          // Right under the points, which use the two marks first.
          ...(points.kind === "unentschieden" ? [] : [ELFMETERSCHIESSEN_MARKS]),
          `${COPY.shared.tiebreak}: ${TIEBREAK[tiebreak]}`,
          `${COPY.shared.saisonPages.cancelledMark(1)}: ${COPY.shared.saisonPages.cancelled(1)}`,
          // Each meaning is the entry the mark's own words come from, so a rewording reaches the key too.
          `${COPY.shared.austritt.disqualifikation.shorthand}: ${COPY.shared.austritt.disqualifikation.state}`,
          `${COPY.shared.austritt.rueckzug.shorthand}: ${COPY.shared.austritt.rueckzug.state}`,
          `Grüner Rand: ${COPY.shared.saisonPages.qualifies.settled}`,
          `Grauer Rand: ${COPY.shared.saisonPages.qualifies.level}`,
        ] as const,
    },

    /** Teams' group filter, and „Alle“ (all), the choice a filter opens on where no entry of its own names a narrower one. */
    filter: { gruppe: COPY.team.gruppe, all: "Alle" },

    team: {
      platz: PLATZ,
      differenz: (difference: number) => `${DIFFERENZ} ${formatSigned(difference)}`,
    },

    spiel: {
      aufstellung: "Aufstellung",
      toreAndCards: "Tore und Karten",
      /**
       * The plural the match's empty section names until its report is adopted, whose goals and cards are not official
       * before: „Noch keine offiziellen Tore und Karten.“
       */
      officialToreAndCards: "offiziellen Tore und Karten",
      eigentor: "Eigentor",
      card: { gelb: "Gelbe Karte", gelb_rot: "Gelb-Rote Karte", rot: "Rote Karte" } satisfies Record<FLCardColour, string>,
      /** A goal's or a card's minute, „23'“ or in stoppage time „45+1'“, as a scoreboard writes it. */
      minute: (minute: string) => `${minute}'`,
      /**
       * A goal or a card as a screen reader hears it, with the player's own club: „23. Minute, Tor, Emma P., Tanne, 1:0“,
       * and in stoppage time „45. Minute plus 1“, since „45+1'“ holds no ordinal to read out.
       */
      spoken: ({ minute, kind, name, club, score }: { minute: string; kind: Copy; name: Words; club: Words; score: Pair | null }) => {
        const [played, added] = minute.split("+");
        const when = `${formatOrdinal(Number(played))} ${COPY.spielplan.minute}${added === undefined ? "" : ` plus ${formatNumber(Number(added))}`}`;
        return [when, kind, textOf(name), textOf(club), ...(score === null ? [] : [formatErgebnis(score)])].join(", ");
      },
      /**
       * A dated match holding no hour, which takes no line-up until its kick-off is set, as both line-up pages title it:
       * its day as the match's row names it, and that the hour is still to settle.
       */
      timeOpen: (day: Copy) => lineOf([day, "Uhrzeit offen"]),
    },
  },

  /** The online sale through StubPunch, shown only while the site is connected to it. */
  tickets: {
    buy: "Online-Tickets",
    label: "Tickets",
    opens: (at: Date) => `Online ab ${formatInstantWithWeekday(at)}\u00A0Uhr`,
    soldOut: "Online ausverkauft, weitere am Spieltag",
    /** A match as its ticket page names it, a knockout one with its round, and by its number until both sides stand. */
    title: ({ team1, team2, saison_phase, for_third_place, spiel_nr }: FLSpielAnnouncement) => {
      const round = for_third_place ? PLATZ_3 : COPY.shared.phase[saison_phase];
      if (team1 === null || team2 === null) return `${round}, ${COPY.spielplan.number(spiel_nr)}`;
      const spiel = COPY.page.spiel({ record: team1 }, { record: team2 });
      return saison_phase === "gruppenphase" ? spiel : `${round}: ${spiel}`;
    },
    /** The Spielplan's removal refused, since buyers would hold tickets for matches the site no longer knows. */
    notCancelled: "StubPunch hat die Absage nicht angenommen. Versuch es später erneut.",
  },

  /** A club's line-up page as its server page and its save word it. */
  aufstellung: {
    /** The moment the seats' changes close, the line-up's `locks_at`, before a save and after it alike. */
    changeableUntil: (moment: string) => `Änderbar bis ${formatInstantShort(moment)}`,
    /** A save's note in the place of „Gespeichert“, naming what the saved line-up is short of, which refuses nothing. */
    savedShort: (shortfalls: readonly [Copy, ...Copy[]]) => `${COPY.shared.saved}, ${formatList(shortfalls)}`,
    shortfall: {
      startelf: "ohne Startelf",
      /** Fewer named than a side fields. */
      picked: (count: number) => `nur ${formatNumber(count)} aufgestellt`,
    },
  },

  /**
   * Every bound the code holds is a parameter, so the text states the one the code keeps; a period a provider or the
   * host holds is written out.
   */
  legal: {
    privacyNotice: {
      controller: {
        heading: "Verantwortlich",
        text: (mail: TextLink<Words>) =>
          [`Verantwortlich ist der ${VEREIN_NAME}, ${VEREIN_ADDRESS}. Du erreichst uns unter `, mail, "."] as const,
      },
      basis: {
        heading: "Rechtsgrundlagen",
        text: "Wo nichts anderes steht, verarbeiten wir deine Daten auf Grundlage von Art.\u00A06 Abs.\u00A01 lit.\u00A0f DSGVO. Unser berechtigtes Interesse ist, den Spielbetrieb der Liga durchzuführen und zu zeigen, dich zu erreichen, Fehler in den Daten zu erkennen und die Website vor Angriffen und Missbrauch zu schützen. Wo du eine Einwilligung gibst, ist sie die Grundlage (Art.\u00A06 Abs.\u00A01 lit.\u00A0a DSGVO). Die Namen des Vorstands im Impressum verlangt das Gesetz (§\u00A018 MStV, §\u00A05 DDG, Art.\u00A06 Abs.\u00A01 lit.\u00A0c DSGVO).",
      },
      provided: {
        heading: "Deine Angaben",
        text: "Deine Daten haben wir von dir, deinem Team, der Person, die dich genannt hat, oder der Person, die dein Spiel pfeift. Kein Gesetz verpflichtet dich zu Angaben. Ohne die Pflichtfelder eines Formulars können wir es aber nicht annehmen. Unterschreibst du den Vertrag mit der Liga, verlangt er dein Geburtsdatum und deine aktuellen Kontaktdaten. Mit deinem Geburtsdatum prüfen wir dein Mindestalter.",
      },
      website: {
        heading: "Website und Browser",
        browser:
          "Cookies setzt die Website nur für die Anmeldung und für Links, die du öffnest. Ob du sie hell oder dunkel siehst, merkt sich dein Browser.",
        turnstile:
          "In öffentlichen Formularen prüft Cloudflare Turnstile anhand von Merkmalen deines Browsers und deiner Verbindung, ob ein Mensch sie abschickt, und nutzt diese Merkmale auch selbst verantwortlich, um automatisierte Zugriffe besser zu erkennen.",
      },
      published: {
        heading: "Was wir veröffentlichen",
        record:
          "Auf der Website stehen Kader, Aufstellungen, Tore, Torschützenlisten, Karten, Name und Anschrift der Schulen, Beschreibungen von Teams und der Grund für einen Rückzug oder eine Disqualifikation.",
        names:
          "Nur mit deiner Einwilligung zeigen wir deinen Vornamen und den Anfangsbuchstaben deines Nachnamens. Du gibst sie für die Website und für Instagram einzeln. Ohne sie steht auf der Website „anonym“. Trikotnummer, Position und Rolle im Kader zeigen wir nur neben deinem Namen. Pfeifst du ein Spiel, steht dein Name dort ab deiner Zusage, neben Datum, Uhrzeit und Spielort.",
        media: "Auch Fotos, Videos und Interviews von dir zeigen wir nur mit deiner Einwilligung, für die Website und für Instagram einzeln.",
        organisers:
          "Mit ihrer Einwilligung nennen wir die Vornamen der Personen, die die Liga organisieren, auch in Quellcode und Programmpaketen, deren frühere Versionen sie auch nach einem Widerruf behalten.",
      },
      recipients: {
        heading: "Empfänger",
        lead: "Außer uns erhalten deine Daten:",
        items: [
          "die Kontaktpersonen deines Teams;",
          "widersprichst du in einer Bewerbung, die Ansprechperson;",
          "wer ein Spiel deines Teams pfeift;",
          "pfeifst du, die Kontaktpersonen der Teams, die dich stellen, deine Adresse eintragen oder deren Spiel du pfeifst;",
          "Hetzner Online GmbH, Nürnberg;",
          "Cloudflare, Inc.;",
          "MongoDB, Inc.;",
          "Resend (Plus Five Five, Inc.);",
          "Google Cloud EMEA Limited, Dublin (Google Workspace for Nonprofits);",
          "die Anbieter privater Postfächer der Verwaltung und des Vereins;",
          "WhatsApp Ireland Limited;",
          "die anderen Mitglieder unserer WhatsApp-Gruppen, nur wenn du es erlaubst;",
          "Meta (Instagram, Threads);",
          "GitHub, Inc.",
        ],
        transfers:
          "In die Vereinigten Staaten übermitteln wir Daten auf Grundlage des Angemessenheitsbeschlusses zum EU-US Data Privacy Framework (Art.\u00A045 DSGVO), in andere Länder ohne Angemessenheitsbeschluss auf Grundlage der Standardvertragsklauseln der Europäischen Kommission (Art.\u00A046 Abs.\u00A02 lit.\u00A0c DSGVO). Eine Kopie der Klauseln schicken wir dir auf Anfrage. Nur für private Postfächer in solchen Ländern gibt es keine geeigneten Garantien.",
      },
      /**
       * The retention table: each store's name, what it holds and how long. A bound the code holds is a parameter; a
       * period a host script, a provider or a person's hand holds is written out.
       */
      retention: {
        heading: "Speicherdauer",
        nameLabel: "Daten",
        content: "Inhalt",
        period: "Dauer",
        rows: [
          // A seat's block holds the person's own confirmation and, beside it, their two consents.
          {
            name: "Bewerbung und Kontaktpersonen",
            content: "Schule, Team, Name, Kontaktdaten, Geburtsdatum, Bestätigung, Einwilligungen",
            period: (bound: RetentionBounds) =>
              `${boundBy(formatNumber(bound.confirmationDays), "Tage")}, wenn unbestätigt oder abgelehnt; ohne Entscheidung bis zum Beginn der Saison; sonst ${YEAR_AFTER}`,
          },
          { name: "WhatsApp-Gruppen", content: "Name, Telefonnummer", period: "bis dein Sitz endet, du nicht mehr pfeifst oder du widerrufst" },
          {
            name: "Registrierung",
            content: "Name, E-Mail-Adresse, Geburtsdatum, Trikotnummer, Position, Stufe, Einwilligungen",
            period: (bound: RetentionBounds) =>
              `${boundBy(formatNumber(bound.confirmationDays), "Tage")}, wenn unbestätigt oder abgelehnt; sonst bis zur Aufnahme, längstens bis zum Ende der Saison`,
          },
          // A returning pupil's earlier squad rows stand until the year after their last.
          {
            name: "Kader und Aufstellungen",
            content: "Name, E-Mail-Adresse, Geburtsdatum, Trikotnummer, Position, Stufe, Rolle, Freigabe, Einwilligungen, Foto",
            period: "bis zum 31.\u00A0Dezember des Jahres nach deiner letzten Saison im Kader",
          },
          {
            name: "Schiedsrichter",
            content: "Name, Kontaktdaten, Geburtsdatum, Team, Honorar, Schiedsrichterschein, Einwilligungen",
            period: (bound: RetentionBounds) =>
              `${boundBy(formatNumber(bound.confirmationDays), "Tage")} ab dem letzten Link, wenn unbestätigt; sonst bis zum 31.\u00A0Dezember des Jahres nach deiner letzten Saison`,
          },
          {
            name: "Veröffentlichtes mit Einwilligung",
            content: "Name auf Instagram, Namen der Organisatoren, Fotos, Videos, Interviews",
            period: `bis du widerrufst; Fotos von Spielen auf der Website längstens ${YEAR_AFTER}`,
          },
          { name: "Gemeldete Bilder", content: "Grund, Notiz, E-Mail-Adresse", period: "bis zur Entscheidung" },
          {
            name: "Teams und Spiele",
            content: "Ergebnisse, Tore, Karten",
            period:
              "als Chronik der Liga; bei Aufstellungen, Toren, Karten und Schiedsrichtern Namen nur, solange der Eintrag der Person besteht",
          },
          {
            name: "Freie Texte zu Spielen",
            content: "Gründe beim Ablehnen eines Termins und beim Eintragen einer Antwort, Bemerkungen",
            period: YEAR_AFTER,
          },
          {
            name: "Gesperrte Adresse",
            content: "Adresse, Grund, Datum",
            period: (bound: RetentionBounds) => `bis zum 31.\u00A0Dezember des ${boundBy(formatOrdinal(bound.banYears), "Jahres")} danach`,
          },
          // The tier by the words its chips show.
          {
            name: ADMINISTRATION_ACCESS,
            content: `Adresse, ${ownerTier} oder Verwaltung, Beginn, Passkeys`,
            period: "bis er endet",
          },
          { name: "Konto", content: "Adresse", period: "solange ein Eintrag besteht" },
          // The sign-in stores the plain address of anyone typed into the form, up to the mail cap.
          {
            name: "Anmeldung und Formulare",
            content: "Adresse, Code; Hashwerte der Adresse",
            period: (bound: RetentionBounds) =>
              `Code ${boundBy(formatNumber(bound.codeMinutes), "Minuten")}; Hashwerte ${boundBy(formatNumber(bound.hashHours), "Stunde")}`,
          },
          {
            name: "Sitzungen",
            content: "Beginn, letzte Nutzung, Art der Anmeldung",
            period: (bound: RetentionBounds) => `${boundBy(formatNumber(bound.sessionDays), "Tage")} nach der letzten Nutzung`,
          },
          {
            name: "Adressänderung",
            content: "Beide Adressen",
            period: "bis zu ihrem Ende",
          },
          {
            name: "Protokoll der Liga",
            content:
              "Wer was wann geändert oder welchen Schiedsrichterschein gesehen hat, ohne Inhalte; die Adresse der Verwaltung und, beim Zugang, der genannten Person",
            period: (bound: RetentionBounds) => boundBy(monthsOf(bound.actionLogYears), "Monate"),
          },
          // The erasure journal is written as the server's own journald lines, kept nine days.
          {
            name: "Protokolle des Servers",
            content:
              "Aufrufe mit IP-Adresse, Zeitpunkt, Seite und Browser; Anmeldungen; Löschungen, Widerrufe und Widersprüche mit der Nummer des Eintrags",
            period: "9\u00A0Tage",
          },
          {
            name: "Unsere E-Mails",
            content: "Inhalt, Adresse, was Resend zur Zustellung meldet",
            period: (bound: RetentionBounds) =>
              `Inhalt bis zum Versand, der Rest ${boundBy(formatNumber(bound.outboxRetentionDays), "Tage")} danach`,
          },
          {
            name: "E-Mails bei Resend",
            content: "Adresse, Betreff, Inhalt",
            period: "30\u00A0Tage, in Sicherungen bis 7\u00A0Tage länger",
          },
          {
            name: "E-Mails an die Liga",
            content: "Absender, Inhalt, Anhänge",
            period: "bis ihr Anliegen erledigt ist; danach bei Google bis 55\u00A0Tage wiederherstellbar, dann binnen 180\u00A0Tagen gelöscht",
          },
          {
            name: "Nachrichten auf WhatsApp, Instagram, Threads und GitHub",
            content: "Absender, Inhalt, Anhänge",
            period: "bis ihr Anliegen erledigt ist; bei den Anbietern und anderen Mitgliedern, solange sie sie behalten",
          },
          {
            name: "Cloudflare",
            content: "Aufrufe; Merkmale deines Browsers in öffentlichen Formularen",
            period: "Aufrufe, solange Cloudflare sie behält; Merkmale 7\u00A0Tage",
          },
          { name: "Sicherungskopien", content: "die ganze Datenbank", period: "etwa 8\u00A0Tage" },
        ],
      },
      erasure: {
        heading: ERASURE,
        text: "Löschen wir deine Daten, bleiben bis zu ihrer Frist Sicherungskopien, E-Mails, Nachrichten, Protokolle, Hashwerte, eine Sperre deiner Adresse und freie Texte. Ohne deinen Namen bleiben Spiele, Aufstellungen, Tore, Karten und der Tag deiner Antwort auf einen Link. Was andere schon erhalten haben, bleibt bei ihnen.",
      },
      rights: {
        heading: "Deine Rechte",
        text: (mail: TextLink<Words>) =>
          [
            "Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit (Art.\u00A015 bis 18 und 20 DSGVO). Eine Einwilligung widerrufst du jederzeit, in deinem Konto oder per E-Mail. Was bis dahin geschah, bleibt rechtmäßig. Für alles genügt eine E-Mail an ",
            mail,
            ".",
          ] as const,
        /** The Art. 21 DSGVO objection, set apart as Art. 21 (4) asks; a callout's text holds no link, so it names the address. */
        objection: {
          title: "Recht auf Widerspruch",
          text: objectionRight(KONTAKT_EMAIL).join(""),
        },
        closing: "Beschweren kannst du dich bei einer Datenschutzaufsichtsbehörde.",
      },
    },

    asOf: legalAsOf,

    terms: {
      scope: { heading: "Geltung", text: "Diese Bedingungen gelten, wenn du ein Foto von dir oder das Logo deines Teams hochlädst." },
      forbidden: {
        heading: "Nicht erlaubt",
        text: "Das Bild darf keine anderen Personen und keine rechtswidrigen, sexuellen, beleidigenden oder anderen unpassenden Inhalte zeigen.",
      },
      licence: {
        heading: "Rechte am Bild",
        text: `Du musst die Rechte daran haben. Der ${VEREIN_NAME} darf es unentgeltlich für die Liga nutzen, ein Foto von dir auf Instagram nur, wenn du dem zugestimmt hast.`,
      },
      consequences: {
        heading: "Folgen",
        text: "Wird das Bild gemeldet, prüft es ein Mensch. Verstößt es gegen diese Bedingungen, löschen wir es. Bei einem schweren oder wiederholten Verstoß können wir deine E-Mail-Adresse sperren.",
      },
    },

    /**
     * The participation agreement's Anlage 1 word for word, each part and point keeping the letter or number the
     * agreement cites it by.
     */
    spielordnung: {
      title: SPIELORDNUNG_TITLE,
      /** Where the text stands in the agreement, on the line of the day its words took effect. */
      dated: (day: CalendarDay) => lineOf(["Anlage 1 der Teilnahme- und Durchführungsvereinbarung", legalAsOf(day)]),
      preamble:
        "Diese kurze Ordnung gilt für alle Spiele der Frankfurt League 2027. Sie soll faire und einfache Abläufe ermöglichen. Für nicht ausdrücklich geregelte Fragen gelten die Fußballregeln des DFB für die Saison 2026/27, soweit nachfolgend keine abweichende Sonderregel festgelegt ist.",
      format: {
        heading: "A Turnierformat",
        items: [
          "Im regulären Format treten 24 Mannschaften in acht Dreiergruppen an. Jede Mannschaft spielt in der Gruppenphase zwei Spiele. Die acht Gruppensieger qualifizieren sich für das Viertelfinale. Danach folgen Halbfinale und Endspiel. Je nach Verlauf bestreitet eine Mannschaft mindestens zwei und höchstens fünf Spiele.",
          "Bei abweichender Teilnehmerzahl oder zwingenden organisatorischen Gründen darf der Verein den Modus angemessen anpassen und informiert die betroffenen Mannschaftsverantwortliche rechtzeitig.",
        ],
      },
      eligibility: {
        heading: "B Spielberechtigung",
        items: [
          "Spielberechtigt sind grundsätzlich Schülerinnen und Schüler des bezeichneten Abiturjahrgangs. Der vollständige Kader ist bis zum bekannt gegebenen Meldeschluss in Textform einzureichen. Nachmeldungen bedürfen der vorherigen Zustimmung des Vereins.",
          "Bei akutem Spielermangel können Personen aus dem unmittelbar darunterliegenden Jahrgang nach vorheriger Genehmigung für das jeweilige Spiel eingesetzt werden. Mannschaften aus Jahrgängen an Schulen mit achtjährigem gymnasialem Bildungsgang dürfen aus Gründen der Fairness pro Spiel bis zu drei Personen aus dem unmittelbar darüberliegenden Jahrgang einsetzen; diese sind vor dem Spiel zu melden.",
          "Der Verein darf geeignete Nachweise der Jahrgangszugehörigkeit verlangen. Angaben sind wahrheitsgemäß zu machen.",
        ],
      },
      play: {
        heading: "C Spieldauer und Spielregeln",
        items: [
          "Ein Spiel dauert regulär 90 Minuten mit zwei Halbzeiten von je 45 Minuten und einer Halbzeitpause von 15 Minuten.",
          "Endet ein Spiel nach 90 Minuten unentschieden, folgt ein Elfmeterschießen. In der Gruppenphase erhält der Sieger des Elfmeterschießens zwei Punkte und die unterlegene Mannschaft einen Punkt.",
          "Spielerwechsel und Rückwechsel sind unbegrenzt möglich. Je Mannschaft dürfen während der regulären Spielzeit höchstens fünf Wechselgelegenheiten genutzt werden; Wechsel zur Halbzeit zählen nicht mit. In der Nachspielzeit sind keine Wechsel zugelassen. Die Wechsel sind mit dem Schiedsrichter abzustimmen.",
          "Gelbe Karten sind Verwarnungen. Bei Gelb-Rot oder Rot darf die betroffene Person am laufenden Spiel nicht weiter teilnehmen; die Mannschaft spielt in Unterzahl. Eine automatische Sperre für das nächste Spiel besteht nicht; bei schweren Fällen kann der Disziplinarausschuss nach §\u00A07 des Hauptvertrags eine Sperre aussprechen.",
          "Entscheidungen des Schiedsrichters im laufenden Spiel sind zu beachten. Fragen zu späteren Sanktionen werden nicht auf dem Spielfeld ausgetragen, sondern nach §\u00A07 des Hauptvertrags behandelt.",
        ],
      },
      scoring: {
        heading: "D Punkte und Tabellen",
        /** The table's two heads, the agreement's own words. */
        ergebnis: "Ergebnis",
        punkte: "Punkte",
        rows: [
          { ergebnis: "Sieg in der regulären Spielzeit", points: 3 },
          { ergebnis: "Sieg im Elfmeterschießen", points: 2 },
          { ergebnis: "Niederlage im Elfmeterschießen", points: 1 },
          { ergebnis: "Niederlage in der regulären Spielzeit", points: 0 },
        ],
        tiebreak:
          "Bei Punktgleichheit entscheidet in dieser Reihenfolge: (1) direkter Vergleich, sofern nur zwei Mannschaften punktgleich sind; (2) Tordifferenz; (3) Anzahl erzielter Tore; (4) Entscheidungsspiel, falls organisatorisch möglich, andernfalls Losentscheid. Die Turnierleitung stellt die offiziellen Ergebnisse und Tabellenstände fest.",
      },
      conduct: {
        heading: "E Termine, Absagen und Verhalten",
        items: [
          "Mannschaften finden sich rechtzeitig vor dem angesetzten Spiel ein. Verspätungen sind der Turnierleitung unverzüglich mitzuteilen.",
          "Eine absehbare Absage soll spätestens sieben Kalendertage vor dem Spiel in Textform mitgeteilt werden. Tritt eine Mannschaft ohne anerkannten Grund nicht an, kann das Spiel mit 0:3 Toren und null Punkten gegen ihn gewertet werden. Finanzielle Folgen richten sich nach Anlage 3.",
          "Beleidigungen, Bedrohungen, körperliche Übergriffe, diskriminierende Äußerungen und das Werfen von Gegenständen sind untersagt. Flucht- und Rettungswege sowie Spielflächen sind freizuhalten. Vorfälle, Verletzungen und Sicherheitsrisiken sind der Turnierleitung möglichst unverzüglich zu melden.",
          "Sportliche und disziplinarische Sanktionen richten sich nach §\u00A07 des Hauptvertrags. Die Korrektur einer Wertung oder ein Ausschluss erfolgt nicht automatisch, sondern nach Prüfung des Sachverhalts, soweit keine unmittelbare Sicherheitsmaßnahme erforderlich ist.",
        ],
      },
    },

    legalNotice: {
      provider: { heading: "Anbieter", name: VEREIN_NAME, address: VEREIN_ADDRESS },
      representation: {
        heading: "Vertretung",
        rule: `Je ${boundBy(formatNumber(VORSTAND_JOINTLY), "Mitglieder")} des Vorstands vertreten den Verein gemeinsam:`,
        member: (name: string, amt: string) => `${name}, ${amt}`,
      },
      contact: {
        heading: "Kontakt",
        /** Before the board's address, which the page sets as a link after it. */
        lead: "E-Mail: ",
        dsa: "Kontaktstelle nach Art.\u00A011 und 12 DSA, auf Deutsch und Englisch",
      },
      register: { heading: "Registereintrag", entry: VEREINSREGISTER },
    },
  },

  /** What each of the league's addresses is for. */
  contact: { general: "Allgemein", board: "Vorstand", sponsoring: "Sponsoring", website: "Website" },

  bewerbung: {
    end: {
      opensOn: bewerbungOpensOn,
      /** A paused window alike, the visitor being able to do nothing about either. */
      closed: BEWERBUNG_CLOSED,
      over: "Die Saison ist vorbei",
      none: "Keine Bewerbung für diese Saison",
      /** The outcome replacing the form, a replayed press alike. */
      submitted: "Bewerbung abgeschickt",
    },
  },

  /**
   * The registration form's page, `ROUTES.registrierung`, beside the form's own words (`PUBLIC_COPY.registrierung`):
   * the line under a box, and a status card's words for each state where no form stands.
   */
  registrierung: {
    /** No public page leads to the form. */
    linkFromTeam: `${REGISTRIERUNG_LINK_FROM_TEAM}.`,
    /** Under the Spielordnung's box, around its page's link, which a box's own label cannot carry. */
    more,
    end: {
      /** The outcome replacing the form, a replayed press alike: the title is what the pupil does next, its word joiner keeping „E-Mail“ whole where Anton has no non-breaking hyphen. */
      submitted: "Bestätige deine Registrierung per E-\u2060Mail",
      /** What helps a pupil who mistyped their address, since the page cannot tell them that they did. */
      nothingArrived: "Nichts angekommen? Schau im Spam nach oder registriere dich über den Link deines Teams neu.",
      /** A paused link; an ended season's reads `bewerbung.end.over`. */
      closed: REGISTRIERUNG_CLOSED,
      /** The form's address opened without a link, where the team's own link still works. */
      linkMissing: REGISTRIERUNG_LINK_FROM_TEAM,
      /** A team not in the season, or out of it. */
      teamNotEntered: "Das Team spielt nicht mit",
    },
  },

  /**
   * The fixed text of a contact person's confirmation page; the Art. 21 objection with the league's address stands in the
   * first-contact mail, and nobody accepts the privacy notice, which informs and asks no consent.
   */
  kontaktConfirmation: {
    /** The person's own entry: the title of a closed row's page, which confirms nothing. */
    ownEntry: "Dein Eintrag",
    opening: {
      /**
       * A seat in an application, naming its holder so a forwarded link says whose seat it is: it names no submitter, the
       * form recording none, and no school, which anyone sending the form types, as the application's mails name none.
       */
      named: (saison: string, seats: Words, holder: Words) =>
        `Die Bewerbung für die ${COPY.shared.saisonNameBound(saison)} nennt dich, ${textOf(holder)}, als ${textOf(seats)}.`,
      /** Seated by the league on a team's season, with no application, naming the holder as `named` does. */
      saisonRow: (team: Words, saison: string, seats: Words, holder: Words) =>
        `Die Liga hat dich, ${textOf(holder)}, für ${textOf(team)} in der ${COPY.shared.saisonNameBound(saison)} als ${textOf(seats)} eingetragen.`,
    },
    /**
     * What the league is and what the seats take on, which the first mail to a person somebody else named has to say: a
     * Trainer binds the team to nothing, so one who holds a second seat reads that seat's.
     */
    duty: (seats: readonly FLKontaktSeat[]) =>
      `Die Frankfurt League ist die Fußballliga der Frankfurter Oberstufen. ${
        seats.some((seat) => seat !== "trainer")
          ? "Du unterschreibst den Vertrag für dein Team, sagst Spiele zu und nimmst Spielerinnen und Spieler in den Kader auf."
          : "Du bekommst die E-Mails des Teams und kannst seine Aufstellungen eintragen."
      }`,
    /** The application's last day as it stands: it goes whole when one of its seats lapses. */
    bewerbungDeadline: (until: CalendarDay) => runsText(bewerbungDeadline(formatDateLong(until))),
    /** The objection's question's sentence, by the record the seat stands on. */
    objectionEffect: {
      bewerbung: "Widersprichst du, entfernen wir deine Angaben aus der Bewerbung.",
      saisonRow: OBJECTION_DELETES_ENTRY,
    },
    /** Why a closed row's page confirms nothing, a club out of the season. */
    teamDeparted: departed,
    /** The last line, around the privacy notice's title, which the page sets as its link. */
    more,
  },

  /**
   * The two ends of an entry's answer, on a contact person's page and a referee's alike, each a title; a link opened
   * again after it titles it with the day (`COPY.shared.end.doneOn`).
   */
  entryConfirmation: {
    confirmed: "Eintrag bestätigt",
    /** A dead link's line: one who confirmed by it signs in, and the league alone sends another. */
    linkInvalid: `Schon bestätigt? Dann melde dich an. Sonst schreib an ${KONTAKT_EMAIL}.`,
    /**
     * The confirmed end's line where the press met a confirmation already standing: the choices this press carried are
     * dropped, and the person may believe them stored.
     */
    choicesKept: "Deine Auswahl von vorher gilt. Ändern kannst du sie im Konto.",
    /** The deadline of an entry that goes alone, a seat on a team's season and a referee's, the page's last paragraph. */
    deadline: (until: CalendarDay) => runsText(entryDeadline(formatDateLong(until))),
    /** The same in the entry's link mail, around its day, which the mail sets semibold. */
    mailDeadline: (day: string) => entryDeadline(day),
    /** Both answers named before the press, in every link mail of an entry, a seat in an application's among them. */
    confirmOrOppose: "Bestätige deinen Eintrag oder widersprich ihm.",
  },

  /**
   * The fixed text of a referee's confirmation page, in the order of a contact's and a pupil's; the age floor is the
   * birthdate field's bound, read off the link's view.
   */
  schiedsrichterConfirmation: {
    /** Its mail's opening too, by who entered the referee: the league, or a club for the league's matches. */
    opening: {
      league: "Die Liga hat dich als Schiedsrichterin oder Schiedsrichter für ihre Spiele eingetragen.",
      team: (team: Words) => `${textOf(team)} hat dich als Schiedsrichterin oder Schiedsrichter für die Spiele der Liga eingetragen.`,
    },
    /** A declaration, not a consent: nothing stores it, and the league sees the licence itself before any booking. */
    scheinHeld: "Ich habe einen gültigen Schiedsrichterschein.",
    scheinShow: "Zeig ihn der Liga in der DFBnet-App, bevor sie dich einteilt.",
    /** Under the birthdate: the league settles the parents' consent with the person, so the site asks and stores nothing. */
    age: (minAge: number) => `${COPY.shared.ageFloor(minAge)}, ${PARENTS_CONSENT}`,
    /** What an objection does, the objection's question's sentence: it erases the entry at once, as a seat's empties the seat. */
    objectionEffect: OBJECTION_DELETES_ENTRY,
    /** The last words of the page's first paragraph, around the privacy notice's title, which the page sets as its link. */
    more,
  },

  /** The fixed text of a pupil's confirmation page, built as `kontaktConfirmation` is. */
  registrierungConfirmation: {
    opening: (team: Words, saison: string) =>
      `Du hast dich über den Link von ${textOf(team)} für den Kader in der ${COPY.shared.saisonNameBound(saison)} registriert.`,
    deadline: (until: CalendarDay) => runsText(registrierungDeadline(formatDateLong(until))),
    more,
    /** A dead link's line, which an admitted pupil meets too. */
    linkInvalid: "Schon bestätigt? Dann melde dich an. Sonst registriere dich über den Link deines Teams neu.",
    /** Beside the act, to a pupil the league holds already: the admission carries this answer onto their one record. */
    replacesEarlier: "Nimmt dein Team dich auf, gilt deine Auswahl für alle Saisons, auch die früheren.",
    /** The done card's title; the link opened again titles it with the day (`COPY.shared.end.doneOn`). */
    confirmed: "Registrierung bestätigt",
    teamDecides: "Dein Team entscheidet, du bekommst eine E-Mail.",
  },

  /**
   * The guides: what a team's contact people, its pupils and the referees do on the site and around it, in the order it
   * falls due. A button, a menu or a state is quoted from its own entry, and each day before a match is the backend's.
   */
  guide: {
    signIn: {
      heading: COPY.page.signIn,
      address: {
        kontakt: (link: TextLink) =>
          ["Öffne „", link, "“ und gib deine E-Mail-Adresse ein. Es muss die sein, die du als Kontaktperson bestätigt hast."] as const,
        spieler: (link: TextLink) => ["Öffne „", link, "“ und gib die E-Mail-Adresse ein, mit der du dich registriert hast."] as const,
        schiedsrichter: (link: TextLink) => ["Öffne „", link, "“ und gib die E-Mail-Adresse ein, an die der Link zum Bestätigen kam."] as const,
      },
      send: `Tippe auf „${PUBLIC_COPY.signIn.sendCode}“. Du bekommst eine E-Mail mit dem Betreff „${SIGN_IN_SUBJECT}“.`,
      type: (minutes: number) => `Gib den 6-stelligen Code ein. Er gilt ${boundBy(formatNumber(minutes), "Minuten")}.`,
      stays: (idle: number, most: number) =>
        `Ein Passwort brauchst du nicht. Du bleibst bis zu ${boundBy(formatNumber(most), "Tage")} angemeldet, wenn du die Website mindestens alle ${boundBy(formatNumber(idle), "Tage")} öffnest.`,
    },
    questions: {
      eyebrow: "Gut zu wissen",
      heading: "Häufige Fragen",
      address: {
        question: "Wie ändere ich meine E-Mail-Adresse?",
        answer: (link: TextLink) =>
          [
            `Unter „${COPY.template.account}“ und „`,
            link,
            "“. Wir schicken einen Code an deine alte und einen an deine neue Adresse, und du gibst beide dort ein.",
          ] as const,
      },
      other: {
        question: "An wen wende ich mich bei anderen Fragen?",
        answer: (league: TextLink<Words>) => ["Schreib uns an ", league, "."] as const,
      },
    },

    kontakt: {
      lead: "Deine Aufgaben als Kontaktperson, Schritt für Schritt.",
      overview: {
        heading: OVERVIEW_HEADING,
        when: "Wann",
        what: "Aufgabe",
        rows: [
          { when: "Zu Beginn", what: "Eintrag bestätigen" },
          { when: "Vor der Saison", what: "Registrierungslink verschicken und Kader zusammenstellen" },
          { when: `Bis ${daySpan(SPIELBESTAETIGUNG_DEADLINE_DAYS)} vor dem Spiel`, what: "Termin zusagen oder ablehnen" },
          { when: `Bis ${daySpan(AUFSTELLUNG_DUE_DAYS)} vor dem Spiel`, what: "Aufstellung eintragen" },
          { when: "Nach dem Spiel", what: "Nichts, das Ergebnis trägt die Liga ein" },
        ],
        signatories:
          "Alle Kontaktpersonen können sich anmelden und bekommen dieselben E-Mails. Termine zusagen und Personen in den Kader aufnehmen können nur Ansprechperson und Stellvertretung.",
        contract:
          "Ansprechperson und Stellvertretung unterschreiben außerdem den Vertrag mit der Liga, unter 18 mit der Zustimmung ihrer Eltern.",
      },
      start: {
        heading: COPY.page.entryConfirmation,
        open: (days: number) =>
          `Öffne die E-Mail „${COPY.page.entryConfirmation}“ und tippe auf den Link. Du hast dafür ${boundBy(formatNumber(days), "Tage")} Zeit.`,
        fill: "Gib dein Geburtsdatum ein, entscheide, was du der Liga erlaubst, und bestätige.",
        change: (minAge: number, link: TextLink) =>
          [
            `Du musst mindestens ${boundBy(formatNumber(minAge), "Jahre")} alt sein. Was du erlaubt hast, kannst du jederzeit ändern, unter „${COPY.template.account}“ und „`,
            link,
            "“.",
          ] as const,
      },
      signedIn: "Danach siehst du die Übersicht deines Teams. Dort steht, was gerade zu tun ist.",
      kader: {
        heading: "Kader zusammenstellen",
        pass: (link: TextLink) =>
          [
            `Öffne „${COPY.page.registrierungen}“ und tippe auf „${AREA_COPY.team.registrierung.copyLink}“. Schick den Link an alle, die mitspielen sollen, am besten zusammen mit dem `,
            link,
            ".",
          ] as const,
        confirm: (days: number) =>
          `Alle registrieren sich selbst und bestätigen das innerhalb von ${boundBy(formatNumber(days), "Tagen")} über den Link in ihrer E-Mail.`,
        admit: `Steht bei einem Namen „${COPY.shared.state.confirmed}“, tippe darauf und wähle „${VERB.admit}“ oder „${VERB.decline}“.`,
        keep: `Unter „${COPY.shared.kader}“ kannst du Nummer, Position, Stufe und Rolle ändern und Personen austragen, die nicht mehr mitspielen.`,
        private: {
          title: "Link nicht veröffentlichen",
          text: "Mit dem Link kann sich jede Person für dein Team registrieren. Gib ihn nur im Team weiter. Registrieren sich Fremde, schreib der Liga.",
        },
        facts: (minAge: number) => [
          `Alle brauchen eine eigene E-Mail-Adresse und müssen mindestens ${boundBy(formatNumber(minAge), "Jahre")} alt sein.`,
          `Wartet eine Registrierung länger als ${daySpan(REGISTRIERUNG_REMINDER_DAYS)} auf deine Antwort, erinnern wir dich per E-Mail.`,
          "Spielen darf, wen die Liga freigegeben hat. Du bekommst dann eine E-Mail.",
          "Wer sich erst nach der Frist registriert, gilt als nachnominiert und zählt nicht zur Kadergröße.",
        ],
      },
      dates: {
        heading: "Termine zusagen",
        ask: `${daySpan(SPIEL_REQUEST_DAYS)} vor dem Spiel bekommst du eine E-Mail mit Datum, Uhrzeit, Ort und Kosten. Das Spiel steht dann auch auf der Übersicht unter „${DATES}“.`,
        answer: `Passt der Termin, tippe auf „${VERB.agree}“. Passt er nicht, tippe auf „${VERB.decline}“ und schlag einen anderen vor.`,
        decides:
          "Über deinen Vorschlag entscheidet die Liga. Bis dahin gilt der alte Termin. Wird das Spiel verlegt, müssen beide Teams neu zusagen, außer es verschiebt sich am Spieltag nur um ein paar Stunden.",
        facts: [
          `Antworte spätestens ${daySpan(SPIELBESTAETIGUNG_DEADLINE_DAYS)} vor dem Spiel. ${daySpan(SPIEL_REMINDER_DAYS)} vor Ablauf der Frist erinnern wir dich. Zusagen kannst du auch danach noch, bis zum Anpfiff.`,
          "Es zählt die erste Antwort aus deinem Team. Danach kann nur noch die Liga sie ändern.",
        ],
      },
      aufstellung: {
        heading: "Aufstellung eintragen",
        open: `Öffne das Spiel unter „${COPY.page.spiele}“ oder auf der Übersicht unter „${COPY.aufstellung.plural}“.`,
        place: "Wähle eine Formation und tippe auf einen freien Platz, um ihn zu besetzen. Setze alle anderen, die dabei sind, auf die Bank.",
        save: `Tippe auf „${VERB.save}“. Beim nächsten Spiel kannst du diese Aufstellung übernehmen.`,
        facts: [
          `Trag sie spätestens ${daySpan(AUFSTELLUNG_DUE_DAYS)} vor dem Spiel ein. Fehlt sie ${daySpan(AUFSTELLUNG_REMINDER_DAYS)} vor dem Spiel noch, erinnern wir dich.`,
          `${counted(AUFSTELLUNG_LOCK_HOURS, "Stunde", "Stunden")} vor Anpfiff wird sie öffentlich. Danach kann nur noch die Liga sie ändern.`,
        ],
      },
      schiedsrichter: {
        heading: "Schiedsrichter stellen",
        text: "Jedes Team sollte in der Saison mindestens einmal eine Schiedsrichterin oder einen Schiedsrichter stellen, aber nicht für ein eigenes Spiel.",
        enter: (link: TextLink) =>
          [
            `Tippe dafür auf der Übersicht unter „${COPY.shared.schiedsrichter}“ auf „${VERB.enter}“ und gib die E-Mail-Adresse der Person ein. Wie es für sie weitergeht, steht im „`,
            link,
            "“.",
          ] as const,
      },
      logo: {
        heading: "Logo hochladen",
        text: `Unter „${COPY.shared.logo}“ kannst du das Logo deines Teams hochladen. Es ist dann für alle auf der Website zu sehen.`,
      },
      trouble: {
        heading: TROUBLE_HEADING,
        text: (league: TextLink<Words>) =>
          [
            "Kann dein Team nicht antreten oder gibt es am Spieltag ein Problem, schreib sofort an ",
            league,
            " oder in die WhatsApp-Gruppe deiner Gruppe, wenn du darin bist.",
          ] as const,
        forfeit: "Tritt dein Team nicht an, kann das Spiel als verloren gewertet werden.",
      },
      questions: {
        noCode: {
          question: NO_CODE_QUESTION,
          answer:
            "Schau im Spam-Ordner nach und prüfe, ob du die richtige Adresse eingegeben hast. Einen Code bekommst du nur an die Adresse, die du als Kontaktperson bestätigt hast.",
        },
        full: {
          question: `Was heißt „${COPY.kader.full}“?`,
          answer: "Dein Team hat die Kadergröße erreicht. Erst wenn du jemanden austrägst, ist wieder ein Platz frei.",
        },
        noMail: {
          question: "Jemand findet die E-Mail zum Bestätigen nicht. Was jetzt?",
          answer: "Oft liegt sie im Spam-Ordner. Sonst kann sich die Person über den Link neu registrieren.",
        },
        undo: {
          question: "Ich habe jemanden aus Versehen abgelehnt oder ausgetragen. Was jetzt?",
          answer: "Hast du die Person abgelehnt, kann sie sich über den Link neu registrieren. Hast du sie ausgetragen, schreib der Liga.",
        },
        handOver: {
          question: "Ich möchte nicht mehr Kontaktperson sein. Was jetzt?",
          answer: "Schreib der Liga, wer deine Aufgabe übernimmt. Sie trägt die Person ein.",
        },
      },
    },

    spieler: {
      lead: "Dein Weg in den Kader, Schritt für Schritt.",
      join: {
        heading: "In den Kader kommen",
        open: "Öffne den Registrierungslink, den du von deinem Team bekommst.",
        fill: "Fülle das Formular aus und schick es ab.",
        confirm: (days: number) =>
          `Öffne die E-Mail „${COPY.page.registrierungConfirmation}“ und tippe auf den Link. Du hast dafür ${boundBy(formatNumber(days), "Tage")} Zeit.`,
        choose: "Gib dein Geburtsdatum ein, entscheide, was die Liga von dir zeigen darf, und bestätige.",
        wait: "Sobald dein Team dich aufgenommen hat, bekommst du eine E-Mail. Spielen darfst du, wenn die Liga dich freigegeben hat.",
        facts: (minAge: number) => [
          `Du musst mindestens ${boundBy(formatNumber(minAge), "Jahre")} alt sein.`,
          "Gib deine eigene E-Mail-Adresse an, nicht die deiner Eltern oder Geschwister. Bleib in jeder Saison bei derselben.",
        ],
      },
      overview: {
        heading: "Deine Übersicht",
        text: "Hier siehst du dein Team, deine Angaben im Kader, alle kommenden Spiele und die, bei denen du dabei warst.",
        calendar: `Mit „${COPY.shared.calendar.trigger}“ kommen die Spiele auch in deinen Kalender.`,
        wrong: "Stimmen Nummer, Position oder Stufe nicht, sag deinem Team Bescheid. Es kann sie ändern.",
      },
      name: {
        heading: NAME_HEADING,
        shown: `Wenn du zustimmst, stehen auf der Website dein Vorname und der Anfangsbuchstabe deines Nachnamens, zum Beispiel „Mia A.“. Wenn nicht, steht dort „${COPY.shared.anonymous}“.`,
        apart: nameApart,
        photo: "Erlaubst du beides für die Website, kannst du dort auch ein Foto von dir hochladen.",
        team: (link: TextLink) =>
          [
            "Dein Team sieht deinen vollen Namen, aber nicht deine E-Mail-Adresse und dein Geburtsdatum. Mehr dazu unter „",
            link,
            "“.",
          ] as const,
      },
      questions: {
        noMail: {
          question: "Ich habe keine E-Mail zum Bestätigen bekommen. Was jetzt?",
          answer: "Schau im Spam-Ordner nach. Ist sie dort nicht, registriere dich über den Link neu und achte auf die richtige Adresse.",
        },
        noCode: {
          question: NO_CODE_QUESTION,
          answer:
            "Schau im Spam-Ordner nach und prüfe, ob du die richtige Adresse eingegeben hast. Einen Code bekommst du erst, wenn du deine Registrierung bestätigt hast.",
        },
        link: {
          question: "Der Registrierungslink funktioniert nicht. Was jetzt?",
          answer: "Frag dein Team. Vielleicht ist der Kader voll, die Registrierung geschlossen oder der Link nicht mehr aktuell.",
        },
        leave: {
          question: "Wie lösche ich mein Konto?",
          answer: (link: TextLink) =>
            [`Unter „${COPY.template.account}“ und „`, link, "“. Damit verlierst du auch sofort deinen Platz im Kader."] as const,
        },
      },
    },

    schiedsrichter: {
      lead: "Deine Aufgaben als Schiedsrichterin oder Schiedsrichter, Schritt für Schritt.",
      overview: {
        heading: OVERVIEW_HEADING,
        when: "Wann",
        what: "Aufgabe",
        rows: [
          { when: "Zu Beginn", what: `Eintrag bestätigen und der Liga deinen ${SCHIEDSRICHTERSCHEIN} zeigen` },
          { when: "Nach der Einteilung", what: "Einsatz zusagen oder ablehnen, spätestens bis zum Anpfiff" },
          { when: "Am Spieltag", what: "Spiel leiten, Tore und Karten notieren" },
          { when: "Nach dem Spiel", what: `${COPY.spielplan.spielbericht} eintragen` },
        ],
      },
      start: {
        heading: "Vor deinem ersten Spiel",
        confirm: (days: number) =>
          `Die Liga oder ein Team trägt dich ein. Öffne die E-Mail „${COPY.page.entryConfirmation}“ und tippe auf den Link. Du hast dafür ${boundBy(formatNumber(days), "Tage")} Zeit.`,
        fill: "Gib deinen Namen, deine Telefonnummer und dein Geburtsdatum ein, entscheide, was du der Liga erlaubst, und bestätige.",
        schein: `Zeig der Liga deinen ${SCHIEDSRICHTERSCHEIN} in der DFBnet-App. Ein Screenshot reicht nicht.`,
        facts: (minAge: number) => [
          `Du musst mindestens ${boundBy(formatNumber(minAge), "Jahre")} alt sein, ${PARENTS_CONSENT}.`,
          "Eingeteilt wirst du nur, wenn dein Schein am Tag des Spiels noch gilt. Hast du einen neuen, zeig ihn der Liga.",
          "Spiele deines eigenen Teams pfeifst du nicht.",
        ],
      },
      signedIn: "Danach siehst du deine Übersicht mit allen Spielen, für die du eingeteilt bist.",
      einsatz: {
        heading: "Einsatz zusagen",
        ask: `Teilt die Liga dich ein, bekommst du eine E-Mail mit dem Betreff „${MAIL_NAME.booked}“, frühestens ${daySpan(SPIEL_REQUEST_DAYS)} vor dem Spiel. Darin stehen Datum, Uhrzeit, Ort und dein ${COPY.shared.payment}.`,
        answer: `Das Spiel steht dann auf deiner Übersicht unter „${DATES}“. Tippe dort auf „${VERB.agree}“ oder „${VERB.decline}“.`,
        facts: [
          "Antworte so früh wie möglich. Lehnst du ab, sucht die Liga jemand anderen.",
          "Wird das Spiel verlegt, bekommst du eine neue E-Mail und antwortest noch einmal.",
        ],
      },
      match: {
        heading: "Spiel leiten",
        rules: (link: TextLink) =>
          ["Es gilt die ", link, " der Liga, für alles andere gelten die Fußballregeln des DFB. Das Wichtigste:"] as const,
        facts: [
          "Ein Spiel hat 2 Halbzeiten von je 45 Minuten und dazwischen 15 Minuten Pause.",
          "Steht es nach 90 Minuten unentschieden, folgt ein Elfmeterschießen, auch in der Gruppenphase.",
          "Jedes Team darf beliebig viele wechseln, auch zurück, aber nur bei 5 Gelegenheiten. Die Halbzeitpause zählt nicht mit, und in der Nachspielzeit wird nicht gewechselt.",
          "Nach Gelb-Rot oder Rot ist das Spiel für die Person vorbei, und ihr Team spielt in Unterzahl. Über eine Sperre entscheidest nicht du.",
        ],
        note: "Notiere bei jedem Tor und jeder Karte die Minute, das Team und die Trikotnummer. Du brauchst sie für den Spielbericht.",
        lineups: `Die Aufstellungen beider Teams stehen ab ${counted(AUFSTELLUNG_LOCK_HOURS, "Stunde", "Stunden")} vor Anpfiff auf der Seite des Spiels.`,
      },
      bericht: {
        heading: `${COPY.spielplan.spielbericht} eintragen`,
        open: `Öffne nach dem Spiel deine Übersicht. Unter „${DATES}“ steht beim Spiel „${BERICHT_MISSING}“. Tippe darauf.`,
        goals: "Trag jedes Tor mit Team, Minute und Name ein. Das Ergebnis ergibt sich daraus.",
        cards: `Trag die Karten ein. Weißt du bei einem Tor oder einer Karte nicht, wer es war, wähle „${AREA_COPY.schiedsrichter.spielbericht.notRecognised}“.`,
        save: `Tippe auf „${VERB.save}“. Der Bericht liegt dann der Liga vor, und sie übernimmt das Ergebnis.`,
        facts: [
          "Bei einem Eigentor wählst du das Team der Person, die es geschossen hat.",
          `Ist ein Team nicht angetreten oder das Spiel abgebrochen, wähle das unter „${COPY.spielplan.sonderereignis.label}“.`,
          `Unter „${COPY.spielplan.remarks}“ kommt alles, was die Liga noch wissen muss, aber ohne Namen.`,
          "Fehlt der Bericht am Tag nach dem Spiel noch, erinnern wir dich. Fehler kannst du bis zum Ende der Saison korrigieren.",
        ],
      },
      payment: {
        heading: `Dein ${COPY.shared.payment}`,
        where: (link: TextLink) =>
          [
            `Dein ${COPY.shared.payment} für ein Spiel steht in der E-Mail zur Einteilung, dein übliches unter „${COPY.template.account}“ und „`,
            link,
            "“. Wie du es bekommst, sagt dir die Liga.",
          ] as const,
      },
      trouble: {
        heading: TROUBLE_HEADING,
        text: (league: TextLink<Words>) =>
          [
            "Kannst du doch nicht kommen oder gibt es am Spieltag ein Problem, schreib sofort an ",
            league,
            " oder in die WhatsApp-Gruppe der Liga, wenn du darin bist.",
          ] as const,
        incidents: "Auch Verletzungen, Beleidigungen, Bedrohungen und andere Vorfälle meldest du der Liga sofort.",
      },
      name: {
        heading: NAME_HEADING,
        shown: `Wenn du zustimmst, stehen ab deiner Zusage dein Vorname und der Anfangsbuchstabe deines Nachnamens auf der Seite des Spiels, neben Datum, Uhrzeit und Ort. Wenn nicht, steht dort „${COPY.shared.anonymous}“.`,
        apart: nameApart,
      },
      questions: {
        noMail: {
          question: "Ich habe keine E-Mail zum Bestätigen bekommen. Was jetzt?",
          answer: "Schau im Spam-Ordner nach. Ist sie dort nicht, schreib der Liga. Sie schickt dir einen neuen Link.",
        },
        noCode: {
          question: NO_CODE_QUESTION,
          answer:
            "Schau im Spam-Ordner nach und prüfe, ob du die richtige Adresse eingegeben hast. Einen Code bekommst du erst, wenn du deinen Eintrag bestätigt hast.",
        },
        noSpiele: {
          question: "Warum werde ich nicht eingeteilt?",
          answer: `Die Liga teilt dich erst ein, wenn du deinen Eintrag bestätigt hast und sie deinen gültigen ${SCHIEDSRICHTERSCHEIN} gesehen hat.`,
        },
        stop: {
          question: "Ich möchte nicht mehr pfeifen. Was jetzt?",
          answer: (link: TextLink) =>
            [
              `Schreib der Liga, dann teilt sie dich nicht mehr ein. Dein Konto löschst du unter „${COPY.template.account}“ und „`,
              link,
              "“.",
            ] as const,
        },
      },
    },
  },

  /**
   * Each listed page's meta description, by its route key: exactly one for every row `ROUTES` lists and none for any
   * other, and a description set nowhere is not inherited from the root either.
   */
  description: {
    home: COPY.brand.description,
    about: `Wer in der ${COPY.brand.name} spielt, nach welchen Regeln und wofür, und wer die Liga organisiert.`,
    saison: (saison: string) => `Die ${COPY.shared.saisonName(saison)} der ${COPY.brand.name} auf einen Blick.`,
    spielplan: (saison: string) =>
      `Alle Spiele der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}, Spieltag für Spieltag, mit Datum, Uhrzeit und Ort.`,
    tabelle: (saison: string) =>
      `Die Tabelle der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}: jede Gruppe mit Spielen, Toren und Punkten.`,
    teams: (saison: string) => `Alle Teams der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}, mit Gruppe und Kader.`,
    team: (team: string, saison: string) => `${team} in der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}: Stand, Spiele und Kader.`,
    kORunde: (saison: string) => `Die K.-o.-Runde der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}: der K.-o.-Baum bis zum Finale.`,
    torschuetzen: (saison: string) => `Die Torschützen der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}.`,
    spiel: (team1: Words, team2: Words, saison: string) =>
      `${COPY.page.spiel(team1, team2)} in der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}: Termin, Ort, Ergebnis und Aufstellungen.`,
    contact: `Die ${COPY.brand.name} erreichst du per E-Mail, auf Instagram und auf Threads.`,
    sponsors: `Die Sponsoren der ${COPY.brand.name}, und wie du die Liga unterstützen kannst.`,
    legalNotice: `Anbieterkennzeichnung der ${COPY.brand.name}.`,
    privacyNotice: `Welche Daten die ${COPY.brand.name} verarbeitet, auf welcher Grundlage und wie lange.`,
    terms: `Die ${COPY.page.terms} der ${COPY.brand.name}.`,
    spielordnung: `Die ${SPIELORDNUNG_TITLE} der ${COPY.brand.name}.`,
  } satisfies Record<ListedRoute, string | ((...names: never) => string)>,
});
