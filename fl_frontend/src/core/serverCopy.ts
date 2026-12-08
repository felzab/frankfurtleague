import "server-only";

import { KONTAKT_EMAIL, VEREIN_ADDRESS, VEREIN_NAME, VEREINSREGISTER, VORSTAND_JOINTLY } from "./brand";
import { boundBy, catalogue, GRANT, lineOf, NIEDERLAGE, runsText, spieleNamed, textOf, waitWords } from "./copy";
import { ADMIN_COPY } from "./copy/admin";
import { COPY } from "./copy/shared";
import { formatDate, formatDateLong, formatDayAndTime, formatInstant, formatList, formatNumber, formatOrdinal, formatSigned } from "./format";

import type { Copy, TextLink, Wait, Words } from "./copy";
import type { CalendarDay, TimeOfDay } from "./format";
import type {
  Code,
  FLBookingResource,
  FLCardColour,
  FLGrantChange,
  FLGrantNoticeStage,
  FLOutboxHandout,
  FLOverviewCardName,
  FLRefusedField,
  FLSpielberichtOpenState,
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
const SIEGE_ELFMETERSCHIESSEN = "SE";
const NIEDERLAGEN_ELFMETERSCHIESSEN = "NE";
const NIEDERLAGE_ELFMETERSCHIESSEN = `${NIEDERLAGE} im ${COPY.spielplan.elfmeterschiessen}`;
const SPIELBETRIEB = "Spielbetrieb";
const gruppeName = COPY.shared.saisonPages.gruppe;
const platzName = (platz: number) => `${formatOrdinal(platz)} ${PLATZ}`;

// A fixture's ground or referee booked at its time elsewhere, and a side out of the season, keyed by the path the save,
// the adoption of a proposed date and a club's proposal name.
const DOUBLE_BOOKED = {
  spielort: "Der Spielort ist zu dieser Zeit schon belegt.",
  schiedsrichter: "Die eingeteilte Person pfeift zu dieser Zeit schon.",
};
const departed = (team: Words) => `${textOf(team)} ist aus der Saison ausgeschieden.`;
const DISQUALIFIED = { team1: departed(team1), team2: departed(team2) };
const ADDRESS_CONFIRMED = "Adresse bestätigt";

/** Every mail the outbox sends, by its kind. */
type MailKind = FLOutboxHandout["data"]["kind"];

// The words a mail's subject and its name in the administration share.
const MAIL_NAME = {
  request: "Anfrage",
  booked: "Einteilung",
  moved: "Verlegt",
  reinstated: "Findet statt",
  unbooked: "Nicht mehr eingeteilt",
  objection: "Widerspruch zum Eintrag",
  zusage: "Zusage",
  absage: "Absage",
  departed: "Ausgeschieden",
  passkeyAdded: "Passkey eingerichtet",
  passkeyErased: "Passkey gelöscht",
  addressChanged: "E-Mail-Adresse geändert",
  addressUnchanged: "E-Mail-Adresse nicht geändert",
};
const MAIL_RECIPIENTS = {
  teamSeats: "An die bestätigten Kontaktpersonen des Teams",
  spielParties: "An alle, die zum Spiel schon angefragt oder eingeteilt sind",
  bewerbungSeats: "An jede Kontaktperson der Bewerbung",
  registered: "An die registrierte Person",
  account: "An die Person des Kontos",
  newAddress: "An die neue Adresse",
  previousAddress: "An die bisherige Adresse",
};
const ADDRESS_CHANGE_OCCASION = "Jemand ändert eine E-Mail-Adresse, selbst oder durch die Verwaltung";
const ERASURE = "Löschung";
const ADMINISTRATION_ACCESS = "Zugang zur Verwaltung";

// The confirmation pages' shared sentences, each written once.
const ageCheck = (minAge: number) => `Mit deinem Geburtsdatum prüfen wir, ob du mindestens ${boundBy(formatNumber(minAge), "Jahre")} alt bist.`;
// Around its day, which a mail sets semibold and a page writes in the sentence's weight (`runsText`).
const entryDeadline = (day: string) => ["Bestätigst du nicht bis zum ", { strong: day }, ", löschen wir deinen Eintrag."] as const;
// The same in an application, where any seat's lapse takes the whole application with it, so the deletion names no day:
// another seat's earlier day can overtake the reader's own.
const bewerbungDeadline = (day: string) =>
  ["Bestätige bis zum ", { strong: day }, ". Bestätigt eine Kontaktperson nicht rechtzeitig, löschen wir die Bewerbung."] as const;
// The same in a pupil's registration, which goes alone.
const registrierungDeadline = (day: string) => ["Bestätigst du nicht bis zum ", { strong: day }, ", löschen wir deine Registrierung."] as const;
// Around the league's address, which a mail sets as its address and a page as its link.
const objectionRight = <Contact>(contact: Contact) =>
  [
    "Du kannst der Verarbeitung deiner Angaben jederzeit widersprechen, aus Gründen, die sich aus deiner besonderen Situation ergeben (Art.\u00A021 DSGVO). Eine formlose E-Mail an ",
    contact,
    " genügt.",
  ] as const;
// Around the privacy notice's link, which the page draws.
const more = (link: TextLink) => ["Mehr unter ", link, "."] as const;
// What an objection does to a contact's seat on a season row and to a referee's entry, each erased in its own write.
const OBJECTION_DELETES_ENTRY = "Widersprichst du, löschen wir deinen Eintrag.";
// A referee's confirmation's opening, which its mail opens on too, and what the league stores of the entry.
const SCHIEDSRICHTER_OPENING = "Die Liga hat dich als Schiedsrichterin oder Schiedsrichter für ihre Spiele eingetragen.";
const SCHIEDSRICHTER_STORED =
  "Wir speichern deinen Namen, deine Kontaktdaten, dein Honorar, dein Geburtsdatum und deine Schule, wenn sie angegeben ist, bis du oder wir den Eintrag beenden.";

/** What a ban does, in its own mail and in the terms. */
const BAN_EFFECT = "Mit ihr kannst du dich nicht anmelden und bekommst keine E-Mails der Liga.";

/**
 * The bounds the code holds that the privacy notice's retention table states, the frontend's and the ones the backend
 * publishes, passed by its page. An hour read „1 Stunde“ is typed as its one figure, the singular being the sentence's.
 */
type RetentionBounds = {
  /** The backend's one `CONFIRMATION_DEADLINE_DAYS`, which bounds every row's unconfirmed and declined items alike. */
  confirmationDays: number;
  addressChangeLinkHours: number;
  code: { minutes: number; mailHours: 1 };
  /** The days a session's row stands past its last use, which the library's sliding expiry and the TTL index keep. */
  sessionDays: number;
  /** How many seasons after its own a ban runs, the backend's `BAN_DURATION_SAISONS`. */
  banSaisons: number;
  /** The days an ended address change's record stands. */
  addressChangeRetentionDays: number;
  /** The years the Protokoll keeps a row, which the table states in months. */
  actionLogYears: number;
  /** The days a sent or given-up mail's row stands. */
  outboxRetentionDays: number;
};

/** A period of whole years as the notice states it, in months: the Protokoll's year reads „12 Monate“. */
const monthsOf = (years: number) => formatNumber(12 * years);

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
    spiel_outside_spieltag: "Dieses Datum liegt außerhalb des Spieltags.",
    state_nichtantreten_without_two_sides: "Beide Teams stehen noch nicht fest.",
    /** A result, a no-show or an abandonment saved before the season's start, which a match editor read since locks. */
    ergebnis_before_saison_start: "Die Saison hat noch nicht begonnen.",
    /**
     * A retired venue or referee a fixture keeps where its save reopens it, which the editor shows marked: a deleted one
     * is a page read before the deletion, which the same sentence sends to the same box.
     */
    booking_unknown_resource: {
      spielort: "Der Spielort ist stillgelegt.",
      schiedsrichter: "Die eingeteilte Person ist stillgelegt.",
    },
    spiel_double_booked: DOUBLE_BOOKED,
    /** The owner's own deletion, on `/erasure` and in Konto: the handover frees the account first. */
    owner_erasure: `Mit der ${ownerTier} lässt sich das Konto nicht löschen.`,
    /** An administrator's own address, which only Konto changes or deletes. */
    own_address: "Für deine eigene Adresse geht das nur im Konto.",
    /** A holder's address, one sentence on an erasure and an address change alike, where a path names the address. */
    admin_address: "Diese Adresse gehört zur Verwaltung.",
    /** An erasure, by an administrator who is not the owner, of the address a holder's pending change moves to. */
    foreign_address_change: `Ein ${GRANT} wechselt zu dieser Adresse, löschen kann nur die ${ownerTier}.`,
    /** A ban entered while no season runs, which a page read again offers just the same. */
    ban_list_no_saison: "Es läuft keine Saison.",
    /** An address change's start, for an address holding no record. */
    address_change_nothing: COPY.shared.nothingAtAddress,
    /** The new address another person stands at, a pupil, an entry or a grant, on the re-send, which holds no box. */
    address_change_taken: "Die neue Adresse ist schon vergeben.",
    /** A person's own start pressed again too soon after the last mail its change owed: the edge's own rate refusal. */
    address_change_started_recently: COPY.shared.failure.tooManyAttempts,
    /** A venue retired while matches still to come are booked there, named by their numbers so they can be moved first. */
    spielort_still_booked: ({ spiel_nrs }: FLRefusedField["ctx"]) =>
      Array.isArray(spiel_nrs) && spiel_nrs.length > 0 ? `Der Spielort ist noch für ${spieleNamed(spiel_nrs)} gebucht.` : undefined,
    /** A referee retired while matches still to come name them, by the matches' numbers. */
    schiedsrichter_still_assigned: ({ spiel_nrs }: FLRefusedField["ctx"]) =>
      Array.isArray(spiel_nrs) && spiel_nrs.length > 0 ? `Die Person ist noch für ${spieleNamed(spiel_nrs)} eingeteilt.` : undefined,
    /** A club the form or the acceptance picked that already stands in the season. */
    bewerbung_picked_team_already_entered: "Diese Schule spielt in dieser Saison schon mit.",
    /** A club's name another club of the season plays under, on the acceptance and the replacement, which show no name box. */
    team_name_taken: "Der Teamname ist schon vergeben.",
    /** A seat write or a fresh link for a seat erased at its person's request, which its row marks „Gelöscht“. */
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
    /** A line-up's save naming more nominees than the eleven lack. */
    aufstellung_nominee_without_shortage: ({ max }: FLRefusedField["ctx"]) =>
      typeof max === "number" ? `Nachnominierte füllen nur die Lücke bis ${formatNumber(max)}.` : undefined,
    // A season's rules, a fact the person reads off the season editor itself. An act the read locks says its lock as its
    // tooltip instead, so a press on a page read before the lock reads the stale-page line.
    rules_bracket_impossible: ADMIN_COPY.saison.bracketImpossible,
    eligibility_disqualified: DISQUALIFIED,
    /**
     * A save after which the bracket would field one club in two matches of one matchday, a club picked by hand
     * standing where the bracket's own wiring leads it too: the same save answers the same, the page being current.
     */
    spieltag_occupied_by_the_resolution: "Ein Team spielt dann zweimal an diesem Spieltag.",
    /**
     * A fixture's save, the match editor's or „Übernehmen“'s, that would delete a later result it was not confirmed
     * to delete, one entered or changed since the question was asked among them: the match editor asks again.
     */
    voided_results_stale: ADMIN_COPY.overview.voidsLater,
    /** An upload the backend cannot read, which no browser running this page sends. */
    photo_unreadable: COPY.shared.failure.unexpected,
    /** A picture past the most a match holds. */
    spiel_photos_full: ({ max }: FLRefusedField["ctx"]) => (typeof max === "number" ? ADMIN_COPY.spiel.photosMax(max) : undefined),
  } satisfies Partial<Record<Code, string | Readonly<Record<string, string>> | ((context: FLRefusedField["ctx"]) => string | undefined)>>,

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
      dates: "Termine",
      bewerbungen: COPY.page.adminBewerbungen,
    } satisfies Record<FLOverviewCardName, string>,
    answerDue: "Antwort heute fällig",
    /** What a fixture lacks, by its own word: „Termin“, or the label its box carries in the match editor. */
    missing: (label: Copy) => `${label} fehlt`,
    spielbericht: {
      proposed: "Spielbericht nicht übernommen",
      differing: "Spielbericht weicht vom Ergebnis ab",
      sides_changed: "Spielbericht nennt andere Teams",
    } satisfies Record<FLSpielberichtOpenState, string>,
    /** A club's proposed date and hour, as a match row writes them; a club the fixture no longer fields is not named. */
    vorschlag: (when: Copy, team: Words | null) => (team === null ? `Schlägt ${when} vor` : `${textOf(team)} schlägt ${when} vor`),
    seatsConfirmed: (confirmed: number, seats: number) =>
      confirmed === seats
        ? "Alle Kontaktpersonen bestätigt"
        : `${formatNumber(confirmed)} von ${boundBy(formatNumber(seats), "Kontaktpersonen")} bestätigt`,
    /**
     * A fault of the bracket or of a fixture's bookings, by its reason: what the administrator can change says which,
     * while every fault in the bracket's wiring, which nobody repairs from a screen, says only that the bracket is faulty.
     */
    fault: {
      gruppe_too_small: (gruppe: string, platz: number) => `${gruppeName(gruppe)} hat keinen ${platzName(platz)}`,
      tie_unresolved: (gruppe: string, platz: number) => `Gleichstand um den ${platzName(platz)} der ${gruppeName(gruppe)}`,
      wiring: `${COPY.shared.kOBaum} fehlerhaft`,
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
    /** The mail's last line, by its kind: what a reader the mail was not meant for does. */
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
      reminderSubject: (day: CalendarDay) => `Erinnerung: Spiel am ${formatDateLong(day)}`,
      /** Both answers named before the press, as the page offers both. */
      confirmAsk: (team: Words) => `Sag den Termin für ${textOf(team)} zu oder schlag einen anderen vor.`,
      answerMissing: (team: Words) => `Die Antwort von ${textOf(team)} fehlt noch.`,
      answerUntil: (day: string) => ["Antworte bis zum ", { strong: day }, "."] as const,
      /** Any seat of the club answers, and the first answer binds the club. */
      firstAnswerCounts: "Es gilt die erste Antwort aus deinem Team.",
      /** The team's half of each cost its request states. */
      kostenbeitrag: {
        mietpreis: `Anteil am ${COPY.shared.mietpreis}`,
        payment: `Anteil am ${COPY.shared.payment}`,
        /** A cost the fixture has not booked yet: a dash would read as nothing owed. */
        unsettled: "Steht noch nicht fest",
        dueOn: "Fällig am",
        /** On a request asking a team about a fixture again, its costs stated again: the site knows no payment, so it says one made counts. */
        paidCounts: "Was dein Team für dieses Spiel schon gezahlt hat, zählt.",
      },

      /** A move, by the day the fixture moved to, or by the day it left where it holds no new one yet. */
      movedSubject: (day: CalendarDay) => `${MAIL_NAME.moved}: Spiel auf den ${formatDateLong(day)}`,
      movedFromSubject: (day: CalendarDay) => `${MAIL_NAME.moved}: Spiel am ${formatDateLong(day)}`,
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
      /** The decline in the word its button and its chip carry, „Ablehnen“ and „Abgelehnt“. */
      sayYesOrNo: "Sag zu oder lehne ab.",
      /** A referee taken off a fixture, around the moment they were booked for. */
      unbookedSubject: (day: CalendarDay) => `${MAIL_NAME.unbooked}: Spiel am ${formatDateLong(day)}`,
      unbooked: (spiel: Words, moment: string) => [`Du pfeifst ${textOf(spiel)} am `, { strong: moment }, " nicht mehr."] as const,

      /** A club's proposal the league discarded, around the moment that stands. */
      keptSubject: (day: CalendarDay) => `${COPY.shared.state.kept}: Spiel am ${formatDateLong(day)}`,
      kept: (spiel: Words, moment: string) => [`${textOf(spiel)} bleibt am `, { strong: moment }, "."] as const,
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

    /**
     * An opponent's word that a club left the season, its lead opening on the club's name, set semibold. A subject naming
     * a team names it last, as every mail's does: a name runs to 60 characters, and a cut subject keeps what it is about.
     */
    austrittNotice: {
      subject: (team: string) => `${MAIL_NAME.departed}: ${team}`,
      lead: (team: string, saison: string) => [{ strong: team }, ` ist aus der ${COPY.shared.saisonNameBound(saison)} ausgeschieden.`] as const,
      /** A match row's label, with its year as every other mail's date has it; undated, what is still to settle. */
      when: (day: CalendarDay | null, time: TimeOfDay | null) =>
        day === null ? COPY.spielplan.when(null, null) : time === null ? formatDateLong(day) : formatDayAndTime(day, time),
    },

    /**
     * An application's mails. A link mail names no submitter, the form recording none, and no school, which anyone sending
     * the form types. A lead sets the name it holds semibold.
     */
    bewerbung: {
      /** Around its day, as `entryConfirmation.mailDeadline`. */
      deadline: (day: string) => bewerbungDeadline(day),
      registeredAs: "Eingetragen als",
      /**
       * A seat's link mail, and the fresh link „Sitz bearbeiten“ mails: each seat holds its own days, so it says one day
       * alone. It opens on its page's opening, `kontaktConfirmation.opening.named`, as every confirmation mail does.
       */
      link: {
        subject: (saison: string) => `${COPY.page.entryConfirmation}: ${COPY.shared.saisonName(saison)}`,
      },
      reminder: {
        subject: (saison: string) => `Erinnerung: Eintrag für die ${COPY.shared.saisonName(saison)}`,
        missing: "Deine Antwort fehlt noch.",
      },
      zusage: {
        subject: (saison: string) => `${MAIL_NAME.zusage} für die ${COPY.shared.saisonName(saison)}`,
        /** The first sentence, the preview, opening on the club's name; the welcome stands apart from it. */
        lead: (team: string, saison: string) => [{ strong: team }, ` spielt in der ${COPY.shared.saisonNameBound(saison)}.`] as const,
        welcome: "Herzlich willkommen.",
        signIn: "Melde dich mit dieser Adresse an, dort findest du dein Team.",
      },
      absage: {
        subject: (saison: string) => `${MAIL_NAME.absage} für die ${COPY.shared.saisonName(saison)}`,
        lead: (team: string, saison: string) =>
          ["Danke für die Bewerbung von ", { strong: team }, ` für die ${COPY.shared.saisonNameBound(saison)}.`] as const,
        decision: "In dieser Saison können wir das Team nicht aufnehmen.",
        /** After `decision`: the decline stands as the application's deletion notice, so no second mail follows. */
        deletion: (days: number) => `Die Bewerbung löschen wir in ${boundBy(formatNumber(days), "Tagen")}.`,
      },
      erasure: {
        subject: (saison: string) => `Bewerbung für die ${COPY.shared.saisonName(saison)} gelöscht`,
      },
      objection: {
        subject: (saison: string) => `${MAIL_NAME.objection}: ${COPY.shared.saisonName(saison)}`,
        lead: (seat: string) => ["Die Kontaktperson als ", { strong: seat }, " hat dem Eintrag widersprochen."] as const,
        // No pronoun: „Diese Angaben“ reads correctly for every seat.
        removed: "Diese Angaben haben wir aus der Bewerbung entfernt.",
        replace: "Soll eine andere Person übernehmen, antworte auf diese E-Mail.",
        /** Around the last day it stands, the deletion coming once that day has passed. */
        until: (day: string) => ["Sonst löschen wir die Bewerbung nach dem ", { strong: day }, "."] as const,
      },
    },

    /** A seat on a team's season: its sentences are the confirmation page's, `kontaktConfirmation`. */
    kontakt: {
      subject: (team: string) => `${COPY.page.entryConfirmation}: ${team}`,
    },

    /** The sign-in code: no button, since a link carrying the code would sign in whoever opened a forwarded mail. */
    signInCode: {
      subject: "Dein Anmeldecode",
      lead: "Mit diesem Code meldest du dich an:",
      validity: (minutes: number) => `Er gilt ${boundBy(formatNumber(minutes), "Minuten")} und nur einmal.`,
      /** Around the host the code is typed on, set semibold. */
      onlyHere: (host: string) => ["Gib ihn nur auf ", { strong: host }, " ein."] as const,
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

    /**
     * The deletion link: the subject and the button are the act's own words, `COPY.page.accountErasure`, and its
     * consequence the deletion box's own sentence, `ACCOUNT_COPY.erasure.description`.
     */
    erasureLink: {
      lead: "Du hast angefordert, dein Konto zu löschen.",
    },

    /**
     * An address change: the address on file's request, then the new address's, and the two notices of its end, sent on
     * every way a change takes.
     */
    addressChange: {
      /** The address on file's request opens on the page's question; the subject is its button's act. */
      previousEffect: "Sie gilt, sobald beide Adressen sie bestätigt haben.",
      /** A holder's own change, which waits whole, in both of its mails. */
      holderWait: (wait: Wait) => `Die neue Adresse gilt erst ${waitWords(wait).span}, nachdem beide Adressen sie bestätigt haben.`,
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

    /**
     * A ban's notice, the one record its reader ever gets: Art. 14 asks the rights here, the transparency guidelines
     * what would surprise the reader, and the shell's objection closes it.
     */
    ban: {
      subject: "Deine E-Mail-Adresse ist gesperrt",
      lead: "Die Verwaltung hat deine E-Mail-Adresse gesperrt.",
      effect: BAN_EFFECT,
      ends: (saison: string) => `Die Sperre endet nach der ${COPY.shared.saisonNameBound(saison)} von selbst.`,
      afterErasure: "Die Sperre bleibt bis zu ihrem Ende, auch wenn wir deine übrigen Daten löschen.",
      rights: (address: string) =>
        ["Schreib uns an ", { address }, ", wenn du eine Kopie deiner Daten willst oder wir sie löschen sollen."] as const,
    },

    /** The notice to every holder and the person named, by what changed. */
    grant: {
      subject: {
        granted: "Neuer Zugang zur Verwaltung",
        handover: `Übergabe der ${ownerTier} angekündigt`,
        address: "Neue Adresse in der Verwaltung",
        revoked: "Zugang zur Verwaltung beendet",
        withdrawn: "Angekündigte Änderung zurückgezogen",
        /** No pass completes an addition and a removal names its own, so only these two complete what they announced. */
        completed: {
          handover: `Übergabe der ${ownerTier} gilt jetzt`,
          address: "Neue Adresse in der Verwaltung gilt jetzt",
        },
      } satisfies Record<FLGrantChange | Exclude<FLGrantNoticeStage, "started" | "completed">, string> & {
        completed: Record<Exclude<FLGrantChange, "granted" | "revoked">, string>;
      },
      lead: {
        granted: (address: string) => `${address} bekommt Zugang zur Verwaltung.`,
        handover: (address: string) => `Die ${ownerTier} der Verwaltung geht an ${address}.`,
        address: (previous: string, next: string) => `${previous} wechselt zu ${next}.`,
        revoked: (address: string) => `${address} hat keinen Zugang zur Verwaltung mehr.`,
        withdrawn: {
          granted: (address: string) => `${address} bekommt keinen Zugang zur Verwaltung.`,
          handover: (address: string) => `Die ${ownerTier} geht nicht an ${address}.`,
          address: (previous: string, next: string) => `${previous} wechselt nicht zu ${next}.`,
          /** The same, where the new address is erased. */
          addressKept: (previous: string) => `${previous} bleibt unverändert.`,
        },
        completed: {
          handover: (address: string) => `${address} leitet jetzt die Verwaltung.`,
          address: (previous: string, next: string) => `${previous} ist jetzt zu ${next} gewechselt.`,
        },
      },
      effectiveFrom: (moment: string) => `Die Änderung gilt ab ${formatInstant(moment)}.`,
      /** The controller's instruction a newly added administrator works under (Art. 29 and 32(4) DSGVO). */
      instruction: "Die Daten, die du in der Verwaltung siehst, nutzt du nur für die Aufgaben der Liga und nach ihren Weisungen.",
      warn: `Stimmt das nicht, melde dich sofort bei der ${ownerTier}.`,
      button: "Zur Verwaltung",
      /** An erased person's address, in the subject's place. */
      unnamedAddress: "Eine nicht genannte Adresse",
      /** The same, as a lead's object after „an“. */
      unnamedTarget: "eine nicht genannte Adresse",
      /** An erased new address, after „zu“. */
      unnamedNewAddress: "einer nicht genannten Adresse",
    },

    /**
     * Every holder's word that a person ended a consent a holder carries out by hand, or erased their account holding
     * one. The lead opens on the name, set semibold, and names each consent as „Widerrufe“ ticks it; a seat's names its
     * club and season.
     */
    withdrawalNotice: {
      subject: (name: string) => `${ADMIN_COPY.withdrawal.object}: ${name}`,
      erasedSubject: (name: string) => `Konto gelöscht: ${name}`,
      lead: (name: string, withdrawn: readonly FLWithdrawalNoticeChoice[], seat: FLWithdrawalNoticeSeat | null) => {
        const consents = formatList(withdrawn.map((choice) => `${choice === "name" ? "zur" : "zu"} ${ADMIN_COPY.withdrawal.choice[choice]}`));
        const where = seat === null ? "" : ` für ${seat.team} in der ${COPY.shared.saisonNameBound(seat.saison_id)}`;

        return [
          { strong: name },
          ` hat${where} ${withdrawn.length === 1 ? "die Einwilligung" : "die Einwilligungen"} ${consents} widerrufen.`,
        ] as const;
      },
      /** What the holder does, one sentence per consent withdrawn. */
      act: {
        name: "Entferne den Namen der Person vom Instagram-Kanal der Liga.",
        whatsapp: "Schreib der Person nicht mehr über WhatsApp und entferne sie aus allen WhatsApp-Gruppen der Liga.",
        media: "Entferne Fotos, Videos und Interviews der Person von der Website und vom Instagram-Kanal der Liga.",
      } satisfies Record<FLWithdrawalNoticeChoice, string>,
    },

    /**
     * The one notice of a deletion: an account's, which reads the deletion box's own sentence as its link's mail does,
     * or an application's that did not come about, to each seat that confirmed.
     */
    deletion: {
      bewerbung: {
        // True of a lapse and of an application undecided at its season's end alike.
        lead: (saison: string) => `Die Bewerbung für die ${COPY.shared.saisonNameBound(saison)} kam nicht zustande.`,
        deleted: "Wir haben sie mit allen Angaben gelöscht.",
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
      key: "Wer den Link hat, kann sich für dein Team registrieren.",
      admission: "In den Kader kommt nur, wen dein Team aufnimmt.",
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
      absage: {
        subject: (team: string) => `${ADMIN_COPY.actionLog.action["registrierung.declined"]}: ${team}`,
        /** The lead opens on the team's name, set semibold. */
        lead: (team: string, saison: string) =>
          [{ strong: team }, ` hat deine Registrierung für die ${COPY.shared.saisonNameBound(saison)} abgelehnt.`] as const,
        askTeam: "Fragen dazu beantwortet dein Team.",
        /** In `askTeam`'s place where the team answered that the address is another person's. */
        otherPerson: "Unter dieser Adresse steht schon eine andere Person.",
        registerAgain: "Registriere dich mit deiner eigenen Adresse neu.",
        /** The decline stands as the registration's deletion notice, as an application's does. */
        deletion: (days: number) => `Die Registrierung löschen wir in ${boundBy(formatNumber(days), "Tagen")}.`,
      },
    },
  },

  /** The administration's pages on the mails the site sends: the list's and a mail's own. */
  adminMails: {
    occasion: "Anlass",
    recipients: "Empfänger",
    subject: "Betreff",
    case: "Fall",
    /** After the subject of a grant's copy to the person it names, which the holders' copy shares. */
    toNamedAddress: "An die genannte Adresse",
    // The 21 days are the backend's 14 days of lead before an answer's deadline and the 7 from there to the match, which
    // it does not publish, so a change there is made here too.
    kind: {
      spiel_request: {
        name: MAIL_NAME.request,
        occasion: "Automatisch, 21\u00A0Tage vor einem Spiel oder sobald die Verwaltung es verlegt",
        recipients: "An die bestätigten Kontaktpersonen beider Teams",
      },
      spiel_reminder: {
        name: "Erinnerung an die Anfrage",
        occasion: "Automatisch, wenn die Antwort eines Teams fehlt",
        recipients: MAIL_RECIPIENTS.teamSeats,
      },
      spiel_einteilung: {
        name: MAIL_NAME.booked,
        occasion: "Automatisch, 21\u00A0Tage vor einem Spiel, zu dem die Verwaltung jemanden einteilt, oder sobald sie es verlegt",
        recipients: "An die eingeteilte Person",
      },
      spiel_moved: {
        name: MAIL_NAME.moved,
        occasion: "Die Verwaltung verlegt ein Spiel, ohne dass sofort eine neue Anfrage folgt",
        recipients: MAIL_RECIPIENTS.spielParties,
      },
      spiel_cancelled: {
        name: "Ausgefallen oder annulliert",
        occasion: "Die Verwaltung trägt ein, dass ein Spiel ausfällt, annulliert ist oder ein Team nicht antritt",
        recipients: MAIL_RECIPIENTS.spielParties,
      },
      spiel_reinstated: {
        name: MAIL_NAME.reinstated,
        occasion: "Die Verwaltung nimmt einen Ausfall zurück",
        recipients: "An alle, die vom Ausfall erfahren haben",
      },
      spiel_einteilung_lifted: {
        name: MAIL_NAME.unbooked,
        occasion: "Die Verwaltung nimmt die eingeteilte Person vom Spiel, oder ein Team scheidet aus",
        recipients: "An die bisher eingeteilte Person",
      },
      spiel_vorschlag_discarded: {
        name: COPY.shared.state.kept,
        occasion: "Die Verwaltung verwirft den Vorschlag eines Teams",
        recipients: MAIL_RECIPIENTS.teamSeats,
      },
      aufstellung_reminder: {
        name: "Erinnerung an die Aufstellung",
        occasion: "Automatisch, wenn vor einem Spiel die Aufstellung fehlt",
        recipients: MAIL_RECIPIENTS.teamSeats,
      },
      schiedsrichter_confirmation: {
        name: "Eintrag als Schiedsrichter",
        occasion: "Die Verwaltung legt eine Schiedsrichterin oder einen Schiedsrichter an, ändert die Adresse oder sendet den Link neu",
        recipients: "An die Schiedsrichterin oder den Schiedsrichter",
      },
      bewerbung_confirmation: {
        name: "Eintrag in der Bewerbung",
        occasion: "Eine Schule bewirbt sich, oder die Verwaltung besetzt einen Sitz neu oder sendet den Link neu",
        recipients: "An jede eingetragene Kontaktperson",
      },
      bewerbung_reminder: {
        name: "Erinnerung an den Eintrag",
        occasion: "Automatisch, wenn eine Kontaktperson nicht geantwortet hat",
        recipients: "An jede Kontaktperson ohne Antwort",
      },
      bewerbung_objection: {
        name: MAIL_NAME.objection,
        occasion: "Eine Kontaktperson widerspricht ihrem Eintrag",
        recipients: "An die Ansprechperson der Bewerbung",
      },
      bewerbung_zusage: {
        name: MAIL_NAME.zusage,
        occasion: "Die Verwaltung nimmt eine Bewerbung an",
        recipients: MAIL_RECIPIENTS.bewerbungSeats,
      },
      bewerbung_absage: {
        name: MAIL_NAME.absage,
        occasion: "Die Verwaltung lehnt eine Bewerbung ab",
        recipients: MAIL_RECIPIENTS.bewerbungSeats,
      },
      kontakt_confirmation: {
        name: "Eintrag im Team",
        occasion: "Die Verwaltung besetzt einen Sitz eines Teams oder sendet den Link neu",
        recipients: "An die eingetragene Kontaktperson",
      },
      invitation: {
        name: ADMIN_COPY.team.registrierungLink,
        occasion: "Die Verwaltung sendet den Registrierungslink",
        recipients: MAIL_RECIPIENTS.teamSeats,
      },
      austritt_notice: {
        name: MAIL_NAME.departed,
        occasion: "Ein Team scheidet aus der Saison aus",
        recipients: "An die Kontaktpersonen der Gegner",
      },
      registrierung_confirmation: {
        name: COPY.page.registrierungConfirmation,
        occasion: "Jemand registriert sich für ein Team",
        recipients: MAIL_RECIPIENTS.registered,
      },
      registrierung_absage: {
        name: ADMIN_COPY.actionLog.action["registrierung.declined"],
        occasion: "Ein Team lehnt eine Registrierung ab",
        recipients: MAIL_RECIPIENTS.registered,
      },
      sign_in_code: {
        name: "Anmeldecode",
        occasion: "Jemand fordert einen Anmeldecode an",
        recipients: "An die eingegebene Adresse",
      },
      passkey_added: {
        name: MAIL_NAME.passkeyAdded,
        occasion: "Jemand richtet im eigenen Konto einen Passkey ein",
        recipients: MAIL_RECIPIENTS.account,
      },
      passkey_erased: {
        name: MAIL_NAME.passkeyErased,
        occasion: "Jemand löscht einen Passkey des eigenen Kontos",
        recipients: MAIL_RECIPIENTS.account,
      },
      account_erasure: {
        name: COPY.page.accountErasure,
        occasion: "Jemand will das eigene Konto löschen",
        recipients: MAIL_RECIPIENTS.account,
      },
      deletion_notice: {
        name: ERASURE,
        occasion: "Die Verwaltung oder eine Frist löscht ein Konto, oder eine Bewerbung kommt nicht zustande",
        recipients: "An die gelöschte Person, oder jede bestätigte Kontaktperson",
      },
      address_change_link: {
        name: COPY.shared.withObject(COPY.shared.addressChange.new, "confirm"),
        occasion: ADDRESS_CHANGE_OCCASION,
        recipients: MAIL_RECIPIENTS.newAddress,
      },
      address_change_notice: {
        name: "Änderung angekündigt",
        occasion: ADDRESS_CHANGE_OCCASION,
        recipients: MAIL_RECIPIENTS.previousAddress,
      },
      address_change_effective: {
        name: MAIL_NAME.addressChanged,
        occasion: "Eine von der Verwaltung eingetragene oder eine Adresse der Verwaltung ist geändert",
        recipients: MAIL_RECIPIENTS.previousAddress,
      },
      address_change_discarded: {
        name: MAIL_NAME.addressUnchanged,
        occasion: "Automatisch, wenn eine bestätigte Adressänderung nicht gilt",
        recipients: MAIL_RECIPIENTS.newAddress,
      },
      grant: {
        name: ADMINISTRATION_ACCESS,
        occasion: "Ein Zugang zur Verwaltung beginnt, endet oder geht über",
        recipients: "An alle in der Verwaltung und die genannte Adresse",
      },
      ban: {
        name: COPY.shared.ban,
        occasion: "Die Verwaltung setzt eine Adresse auf die Sperrliste",
        recipients: "An die gesperrte Adresse, wenn sie ein Konto hat",
      },
      withdrawal_notice: {
        name: ADMIN_COPY.withdrawal.object,
        occasion: "Jemand widerruft eine Einwilligung oder löscht das eigene Konto mit einer Einwilligung",
        recipients: "An alle in der Verwaltung",
      },
    } satisfies Record<MailKind, { name: string; occasion: string; recipients: string }>,
  },

  /**
   * The two pages a mail opens for the account, the address change's and the deletion's. The address change's two
   * mails open on these pages' questions.
   */
  addressChange: {
    previous: {
      question: "Für dein Konto soll eine neue E-Mail-Adresse gelten.",
      confirmed: "Änderung bestätigt",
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
    question: "Alles oben wird endgültig gelöscht.",
  },

  /**
   * The landing's sections and the blocks About, Kontakt and the sponsors page share with it, each read by a Server
   * Component.
   */
  landing: {
    tagline: "Frankfurts Abi-Jahrgänge spielen um den Titel",
    /**
     * The two paragraphs the league describes itself with, under the tagline and at the head of About: what the league
     * is, then who stands behind a team and who runs it.
     */
    paragraphs: [
      COPY.brand.description,
      "Hinter jedem Team steht eine ganze Schule, die zu den Spielen kommt und mitfiebert. Ehrenamtliche aus den Jahrgängen organisieren die Liga, von der Bewerbung bis zum Finale.",
    ],
    toBewerbung: "Zur Bewerbung",
    toSaison: "Zur Saison",

    /** The league's short facts, each written once. */
    about: {
      who: {
        title: "Wer spielt",
        text: "Der Abi-Jahrgang, für den das Team antritt, in Ausnahmen auch der Jahrgang darunter oder darüber. Lehrkräfte sind als Fans willkommen.",
      },
      rules: {
        title: "Die Regeln",
        text: "11 gegen 11 über 90\u00A0Minuten, bei Unentschieden mit Elfmeterschießen. Die Schiedsrichter kommen, soweit möglich, von außerhalb.",
      },
      purpose: {
        title: "Wofür",
        text: "Vom Verkauf vor Ort gehen je 40\u00A0% an beide Teams, der Rest an das Preisgeld und die Liga. Was ein Team im Vorverkauf einnimmt, behält es.",
      },
      spielorte: { title: COPY.page.adminSpielorte, text: "Kein zentraler Platz. Wo und wann ein Spiel stattfindet, steht im Spielplan." },
      admission: { title: "Eintritt", text: "5\u00A0€, im Vorverkauf der Teams 3 bis 5\u00A0€. Mitglieder des Vereins haben freien Eintritt." },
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
        text: "Wir prüfen die Bewerbung und sagen zu oder ab. Mit der Zusage ist deine Schule Teil der Saison.",
      },
      register: {
        title: "Spieler registrieren",
        text: "Dein Team bekommt einen Link, über den sich dein Jahrgang registriert. Die Kontaktpersonen nehmen die Spieler in den Kader auf.",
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

    /** The visitors' questions closing About; an age is the bound the code keeps. */
    questions: {
      eyebrow: "Gut zu wissen",
      title: "Häufige Fragen",
      playerAge: {
        question: "Wie alt muss ich sein, um mitzuspielen?",
        answer: (minAge: number) =>
          `Aus datenschutzrechtlichen Gründen musst du mindestens ${boundBy(formatNumber(minAge), "Jahre")} alt sein. Außerdem musst du in der Regel in der zwölften Klasse sein.`,
      },
      joinKader: {
        question: "Wie komme ich in den Kader meines Teams?",
        answer:
          "Den Kader legen die drei Kontaktpersonen des Teams fest: Ansprechperson, Stellvertretung und Trainerin oder Trainer. Ein paar Monate vor der Saison bekommen sie einen Registrierungslink und leiten ihn an die ausgewählten Spielerinnen und Spieler weiter. Wer sich darüber registriert und die Registrierung bestätigt, kann in den Kader aufgenommen werden.",
      },
      kontaktpersonen: {
        question: "Wer kann Kontaktperson sein?",
        answer: (signatoryAge: number, trainerAge: number) =>
          `Jedes Team hat eine Ansprechperson, eine Stellvertretung und eine Trainerin oder einen Trainer. Da Ansprechperson und Stellvertretung den Vertrag für das Team abschließen, müssen sie mindestens ${boundBy(formatNumber(signatoryAge), "Jahre")} alt und zwei verschiedene Personen sein. Wer das Team trainiert, muss mindestens ${boundBy(formatNumber(trainerAge), "Jahre")} alt sein und kann zusätzlich eine der beiden anderen Aufgaben übernehmen.`,
      },
      noShow: {
        question: "Was passiert, wenn ein Team nicht antritt?",
        answer:
          "Fehlt ein Team ohne anerkannten Grund, kann das Spiel mit 0:3 und null Punkten gegen das Team gewertet werden. Dazu kann eine Geldstrafe kommen. Sie wird von der Liga verhängt und orientiert sich streng am Vertrag.",
      },
      schiedsrichter: {
        question: "Kann ich Spiele pfeifen?",
        answer: (minAge: number) =>
          `Grundsätzlich darf jede Person pfeifen, die mindestens ${boundBy(formatNumber(minAge), "Jahre")} alt ist und einen Schiedsrichterschein hat. Sie wird dafür wie für ein normales Spiel vergütet. Jedes Team sollte im Laufe der Saison mindestens einmal eine Schiedsrichterin oder einen Schiedsrichter stellen, aber nicht beim eigenen Spiel.`,
      },
      publishedName: {
        question: "Steht mein Name auf der Website?",
        answer:
          "Wenn du bei deiner Registrierung eingewilligt hast, stehen dein Vorname und der Anfangsbuchstabe deines Nachnamens auf der Website und auf Instagram. Sonst steht dort „anonym“.",
      },
      media: {
        question: "Gibt es Fotos von mir?",
        answer:
          "Fotos, Videos und Interviews von dir zeigen wir nur mit deinem Einverständnis, hier und auf Social Media. Meldest du ein Foto, nehmen wir es sofort herunter.",
      },
      retention: {
        question: "Wie lange speichert die Liga meine Daten?",
        answer: (privacyNotice: TextLink) =>
          [
            "Die Daten aller Spielerinnen und Spieler werden spätestens am Ende der Saison nach ihrer letzten im Kader gelöscht. Alles Weitere findest du unter „",
            privacyNotice,
            "“.",
          ] as const,
      },
      costs: {
        question: "Was kostet die Teilnahme für eine Schule?",
        answer:
          "Nimmt dein Team teil, erfährst du bei der Generalversammlung alles im Detail. Eine Teilnahmegebühr gibt es nicht. Grundsätzlich zahlt jedes Team die Hälfte der Kosten eines Spiels, also Platz und Schiedsrichter.",
      },
      tickets: {
        question: "Wo gibt es Tickets im Vorverkauf?",
        answer:
          "Den Vorverkauf übernehmen die Schulen selbst, meist in der Pause auf dem Schulhof. Danach gibt es Tickets nur noch am Spieltag.",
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
      school: { title: "Deine Schule will antreten" },
      question: { title: "Du hast eine Frage" },
      support: "Du willst die Liga unterstützen",
    },

    schools: { eyebrow: "Wer dabei ist", title: (saison: string) => `Schulen der ${COPY.shared.saisonName(saison)}` },

    saison: {
      opening: (when: Copy) => `Anpfiff ${when}`,
      windowUntil: (until: CalendarDay) => `Bewerbungen bis ${formatDate(until)}`,
      last: "Zuletzt",
      next: "Als Nächstes",
      platz: platzName,
      /** A place left vacant, its club having left the season before it was decided, beside the dashed open plaque. */
      vacant: "Nicht vergeben",
    },
  },

  notFound: "Seite nicht gefunden",

  /** One paragraph of a confirmation page, its sentences in reading order. */
  paragraph: (...sentences: Copy[]) => sentences.join(" "),

  /**
   * The areas under `/area` as a server page alone words them, beside `AREA_COPY`: the landing of a person no entry
   * admits to a page, a row's line, and the match report's pages where no form stands.
   */
  area: {
    /** Konto's callout for a signed-in person no entry admits to a page, by what stands in the way. */
    noRole: {
      none: "Du hast gerade keine Funktion.",
      /** A contact person or a referee whose own link is unanswered. */
      unconfirmed: "Dein Eintrag ist noch nicht bestätigt.",
      /** A pupil whose confirmed registration waits on the team. */
      notAdmitted: "Dein Team hat dich noch nicht aufgenommen.",
    },
    schiedsrichter: {
      /** Before the kick-off, named by its day and time as the match's row names them (`COPY.spielplan.when`). */
      spielberichtFrom: (when: Copy) => `Spielbericht ab ${when}`,
      /** A fixture another referee is booked onto, or one a club's exit took the booking off, on the list's chip too. */
      unbooked: MAIL_NAME.unbooked,
      /** A finished season's fixture whose report was never written, which its form takes no more of. */
      unreported: "Kein Spielbericht eingetragen",
    },
  },

  /** One word for where a season stands: before its start, running, or over once its places are decided. */
  saisonState: { planned: "Geplant", running: "Läuft", decided: "Vorbei" },

  /** The public season pages and the kit's season blocks, drawn on the server alone. */
  saison: {
    gruppe: gruppeName,
    platz3: "Spiel um Platz 3",
    labelled: (label: Words, when: Words) => lineOf([textOf(label), textOf(when)]),
    /**
     * Where a club stands, under its name in a match head, linking to its row on the Tabelle; a club that has
     * played no match holds no place yet, and the line names its group alone.
     */
    standing: (platz: number | null, gruppe: string) => lineOf([platz === null ? null : platzName(platz), gruppeName(gruppe)]),

    /** The Tabelle's and the club page's column heads: the short forms on every width. */
    column: {
      platz: PLATZ,
      team: COPY.shared.facts.team,
      spiele: SPIELE_SHORT,
      siege: "S",
      siegeElfmeterschiessen: SIEGE_ELFMETERSCHIESSEN,
      niederlagenElfmeterschiessen: NIEDERLAGEN_ELFMETERSCHIESSEN,
      unentschieden: "U",
      niederlagen: "N",
      /** A phone's one column for the three counts, its figures in green, yellow and red. */
      record: "S-U-N",
      differenz: DIFFERENZ,
      punkte: "Pkt.",
      nummer: "Nr.",
    },

    /**
     * The ⓘ after each group's title on the Tabelle. The green edge marks a place a club holds alone within the qualifier
     * count as the table stands, in a running season too, and the grey edge of a shared place is no qualifier.
     */
    tabelle: {
      /**
       * A key to the standing's marks, one short line each: each mark, then what it says, a shoot-out's two columns only
       * where the season's group phase plays one and the table draws them.
       */
      help: (elfmeterschiessenInGruppenphase: boolean) =>
        [
          `${COPY.shared.saisonPages.cancelledMark(1)} bei ${SPIELE_SHORT}: ${COPY.shared.saisonPages.cancelled(1)}`,
          ...(elfmeterschiessenInGruppenphase
            ? [
                `${SIEGE_ELFMETERSCHIESSEN}: ${COPY.spielplan.siegElfmeterschiessen}`,
                `${NIEDERLAGEN_ELFMETERSCHIESSEN}: ${NIEDERLAGE_ELFMETERSCHIESSEN}`,
              ]
            : []),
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
       * The plural the match's empty timeline names until its report is adopted, whose goals and cards are not official
       * before: „Noch keine offiziellen Tore und Karten.“
       */
      officialToreAndCards: "offiziellen Tore und Karten",
      eigentor: "Eigentor",
      card: { gelb: "Gelbe Karte", gelb_rot: "Gelb-Rote Karte", rot: "Rote Karte" } satisfies Record<FLCardColour, string>,
      event: (what: Copy, who: Words) => lineOf([what, textOf(who)]),
      /**
       * A dated match holding no hour, which takes no line-up until its kick-off is set, as both line-up pages title it:
       * its day as the match's row names it, and that the hour is still to settle.
       */
      timeOpen: (day: Copy) => lineOf([day, "Uhrzeit offen"]),
    },
  },

  /**
   * The two legal pages' text. Every bound the code holds, the frontend's or one the backend publishes, is a parameter,
   * so the text states the one the code keeps; a period a provider or the host holds is written out.
   */
  legal: {
    privacyNotice: {
      firstLayer: {
        heading: "Das Wichtigste",
        items: [
          `Verantwortlich ist der ${VEREIN_NAME}, ${VEREIN_ADDRESS}.`,
          "Wir verarbeiten, was du uns für eine Bewerbung, einen Kader, ein Spiel oder deine Anmeldung angibst, und die technischen Daten jedes Aufrufs.",
          "Wir brauchen diese Daten, um den Spielbetrieb der Liga durchzuführen, dich zu erreichen und die Website sicher zu betreiben.",
          "Öffentlich sind Teams, Spielpläne, Ergebnisse und Aufstellungen. Deinen Namen zeigen wir dort nur mit deiner Einwilligung.",
          "Wir messen nicht, was du auf der Website tust, und verkaufen keine Daten.",
          "Du kannst Auskunft über deine Daten verlangen, ihre Berichtigung, Löschung oder Einschränkung und ihre Herausgabe. Du kannst widersprechen und jede Einwilligung widerrufen. Und du kannst dich bei der Aufsichtsbehörde beschweren.",
        ],
        contact: (mail: TextLink<Words>) => ["Dafür genügt eine formlose E-Mail an ", mail, "."] as const,
      },
      basis: {
        heading: "Rechtsgrundlagen",
        text: "Wo nichts anderes steht, verarbeiten wir deine Daten auf Grundlage von Art.\u00A06 Abs.\u00A01 lit.\u00A0f DSGVO. Unser berechtigtes Interesse ist, den Spielbetrieb der Liga durchzuführen, dich zu erreichen, Fehler in den Daten zu erkennen und die Website vor Angriffen und Missbrauch zu schützen. Wo du eine Einwilligung gibst, ist sie die Grundlage (Art.\u00A06 Abs.\u00A01 lit.\u00A0a DSGVO). Die Namen des Vorstands im Impressum nennen wir, weil das Gesetz es verlangt (§\u00A05 DDG, Art.\u00A06 Abs.\u00A01 lit.\u00A0c DSGVO).",
      },
      website: {
        heading: "Website und Browser",
        requests:
          "Jede Anfrage an die Website läuft zuerst über Cloudflare, Inc. Cloudflare sieht dabei deine IP-Adresse, die aufgerufene Adresse, die Angaben deines Browsers und jedes Formular, das du abschickst. Bei jedem Aufruf speichert unser Server deine IP-Adresse, den Zeitpunkt, die aufgerufene Seite, den Statuscode und die Kennung deines Browsers.",
        // The passkey cookie's 5 minutes are Better Auth's own, set alike for setting a passkey up and signing in, under no
        // exported name; the mailed link's hour is typed as its one figure, the singular „Stunde“ being the sentence's.
        browser: (codeMinutes: number, mailedLinkHours: 1) =>
          `In deinem Browser legt die Website nur ab, was ihr Betrieb braucht. Meldest du dich an, legt sie ein Sitzungs-Cookie ab. Richtest du einen Passkey ein oder meldest du dich mit ihm an, legt sie ein Cookie ab, das 5\u00A0Minuten gilt. Forderst du einen Code zur Anmeldung an, legt sie ein Cookie ab, das den Code an diesen Browser bindet; es gilt ${boundBy(formatNumber(codeMinutes), "Minuten")}. Öffnest du einen Link aus einer E-Mail oder den Registrierungslink deines Teams, hält ein Cookie ihn ${boundBy(formatNumber(mailedLinkHours), "Stunde")} lang, bis du ihn benutzt. Im lokalen Speicher legt sie die Darstellung ab, die du wählst.`,
        turnstile:
          "Auf der Anmeldeseite, im Bewerbungsformular und im Registrierungsformular prüft Cloudflare Turnstile, ob ein Mensch das Formular abschickt. Dafür fragt Turnstile Merkmale deines Browsers und deiner Verbindung ab. Cloudflare nutzt sie auch in eigener Verantwortung, um seine Erkennung automatisierter Zugriffe zu verbessern. Was die Website in deinem Browser ablegt und was Turnstile abfragt, ist nach §\u00A025 Abs.\u00A02 Nr.\u00A02 TDDDG ohne Einwilligung zulässig.",
      },
      bewerbung: {
        heading: "Bewerbung einer Schule",
        form: "Das Bewerbungsformular fragt Angaben zur Schule und zu ihrem Team ab, darunter die Anschrift der Schule. Für jeden Sitz fragt es Name, E-Mail-Adresse und Telefonnummer einer Person ab. Die Sitze sind Trainerin oder Trainer, Ansprechperson und Stellvertretung. Eine Person kann 2 Sitze haben. Freiwillig sind nur die Website der Schule, der Trikotsatz und der Wunschgegner. Die Angaben zu den Kontaktpersonen erhalten wir von der Person, die die Bewerbung einreicht.",
        confirmation: (days: number, trainerAge: number, otherAge: number) =>
          `Jede Kontaktperson bestätigt ihren Eintrag innerhalb von ${boundBy(formatNumber(days), "Tagen")} über einen eigenen Link mit ihrem Geburtsdatum, oder sie widerspricht ihm. Das gilt auch, wenn wir sie selbst eintragen. Liegen an einer E-Mail-Adresse schon mehrere offene Links der Saison, bekommt sie keinen weiteren, außer die Liga sendet ihn. Das Mindestalter ist ${boundBy(formatNumber(otherAge), "Jahre")}. Für eine Trainerin oder einen Trainer ohne zweiten Sitz ist es ${boundBy(formatNumber(trainerAge), "Jahre")}.`,
        // An objection's mail names the seat it emptied, never its holder.
        visibility:
          "Widerspricht eine Kontaktperson, erfährt die Ansprechperson ihren Sitz, nicht ihren Namen. Die Kontaktpersonen eines Teams sehen in dessen Übersicht die Namen und Sitze der anderen und wer bestätigt hat. E-Mail-Adresse, Telefonnummer und Geburtsdatum der anderen sehen sie nicht.",
        outcome:
          "Widerspricht eine Kontaktperson, entfernen wir ihre Angaben aus der Bewerbung. Bestätigt eine Kontaktperson nicht rechtzeitig, löschen wir die Bewerbung und schreiben das allen, die ihren Eintrag bestätigt haben. Haben wir sie direkt bei einem Team eingetragen, löschen wir nur ihren Eintrag.",
      },
      kader: {
        heading: "Im Kader",
        text: (minAge: number, days: number) =>
          `Für den Kader eines Teams registrierst du dich über dessen Link mit Name und E-Mail-Adresse. Wenn du willst, gibst du auch Trikotnummer, Position und Stufe an. Innerhalb von ${boundBy(formatNumber(days), "Tagen")} bestätigst du über einen Link mit deinem Geburtsdatum, dass du mindestens ${boundBy(formatNumber(minAge), "Jahre")} alt bist. Über die Aufnahme entscheiden die Kontaktpersonen des Teams. Deine E-Mail-Adresse, dein Geburtsdatum und deine Einwilligungen sehen sie nicht. Wer ein Spiel deines Teams pfeift, sieht für den Spielbericht beide Kader mit Vor- und Nachnamen und Trikotnummer.`,
      },
      schiedsrichter: {
        heading: "Schiedsrichterinnen und Schiedsrichter",
        text: (days: number, minAge: number) =>
          `Pfeifst du für die Liga, tragen wir dich mit Name, Kontaktdaten, Schule und Honorar ein. Diese Angaben haben wir von dir oder von der Person, die dich genannt hat. Über einen Link bestätigst du den Eintrag innerhalb von ${boundBy(formatNumber(days), "Tagen")} mit deinem Geburtsdatum. Pfeifen kann, wer mindestens ${boundBy(formatNumber(minAge), "Jahre")} alt ist. Die Kontaktpersonen beider Teams erfahren die Hälfte deines Honorars, weil jedes Team eine Hälfte zahlt. ${OBJECTION_DELETES_ENTRY}`,
      },
      spiele: {
        heading: "Spiele und Spielberichte",
        // The decline's box is labelled „Grund“, and the administration's entry of an answer requires one.
        text: "Vor einem Spiel fragen wir beide Teams und die Schiedsrichterin oder den Schiedsrichter, ob der Termin steht. Wer einen Termin ablehnt, kann einen Grund als freien Text angeben. Trägt die Verwaltung eine Antwort ein, schreibt sie dazu, wie sie zustande kam. Nach dem Spiel trägt die Schiedsrichterin oder der Schiedsrichter einen Spielbericht ein: Ergebnis, Tore und Karten mit Minute und Person sowie Bemerkungen als freien Text.",
      },
      /** A person's sign-in and account; what holds only with access to the administration is `administration`'s. */
      account: {
        heading: "Anmeldung und Konto",
        signIn: (codeMinutes: number) =>
          `Du meldest dich mit einem Code an, den wir dir schicken. Den Code löschen wir nach ${boundBy(formatNumber(codeMinutes), "Minuten")}.`,
        sessions: (idleDays: number, days: number, sessionDays: number) =>
          `Eine Sitzung endet nach ${boundBy(formatNumber(idleDays), "Tagen")} ohne Nutzung, spätestens nach ${boundBy(formatNumber(days), "Tagen")}. Wir löschen eine Sitzung ${boundBy(formatNumber(sessionDays), "Tage")} nach ihrer letzten Nutzung.`,
        changes: (linkHours: number) =>
          `Änderst du deine E-Mail-Adresse selbst, gilt jeder Link dafür ${boundBy(formatNumber(linkHours), "Stunden")}.`,
        erasure: "Dein Konto bleibt, bis du es löschst oder unter deiner Adresse kein Eintrag mehr bei uns besteht.",
        ban: "Stört eine Adresse den Spielbetrieb, kann die Verwaltung sie sperren. Mit ihr meldet sich dann niemand an, und sie bekommt keine E-Mails. Hat sie ein Konto, schreiben wir das dorthin.",
      },
      /** What holds only with access to the administration, the passkey among it: no other account holds one. */
      administration: {
        heading: ADMINISTRATION_ACCESS,
        // The changes a grant's notice is about, each told to every holder and to the address it names.
        text: `Mit Zugang zur Verwaltung meldest du dich nur mit einem Passkey an. Seinen privaten Schlüssel speichern wir nie. Kommt ein Zugang hinzu, endet einer, ändert eine Person mit Zugang ihre Adresse oder soll die ${ownerTier} wechseln, erfahren alle mit Zugang und die Person, um die es geht, sofort davon. Mit der ${ownerTier} kannst du dein Konto erst nach ihrer Übergabe löschen, weil die Liga immer eine ${ownerTier} braucht. Deine Rechte unter „Deine Rechte“ bleiben davon unberührt.`,
      },
      mail: {
        heading: "E-Mail und Nachrichten",
        resend: "Unsere E-Mails verschicken wir über Resend. Resend meldet uns, ob eine E-Mail ankommt. Das speichern wir bei der Nachricht.",
        forwarding:
          "E-Mails an die Liga kommen in ihr Postfach bei Google Workspace. Ein Mitglied des Vorstands liest dieses Postfach. Das Postfach leitet jede Nachricht an ein Mitglied des Vereins weiter.",
        whatsapp:
          "Über WhatsApp schreiben wir dir nur, wenn du das erlaubt hast oder uns dort schreibst. Dann erhält WhatsApp deine Telefonnummer und die Nachrichten. Hast du es erlaubt, nehmen wir dich auch in unsere WhatsApp-Gruppen auf, wo die anderen Mitglieder deinen Namen und deine Telefonnummer sehen. Widerrufst du, entfernen wir dich daraus.",
        meta: "Nachrichten an die Liga auf Instagram und Threads kommen in ihr Konto bei Meta.",
      },
      published: {
        heading: "Was wir veröffentlichen",
        record:
          "Auf der Website stehen Name, Kürzel, Schule und Anschrift jedes Teams. Dazu kommen Spielpläne, Ergebnisse und Tabellen. Aufstellungen stehen dort, sobald ein Team sie einträgt, Tore und Karten, sobald der Spielbericht feststeht. Als freier Text stehen dort Notizen zu Spielen, Beschreibungen von Teams und der Grund für einen Rückzug.",
        names: `Bist oder warst du im Kader, zeigen wir deinen Vornamen und den Anfangsbuchstaben deines Nachnamens: im Kader, in Aufstellungen, bei Toren und Karten, auf dem Instagram-Kanal der Liga und auf der Seite „${COPY.spielplan.scorers}“. Dort zählen wir deine Tore einer Saison, sobald der Spielbericht feststeht. Pfeifst du, zeigen wir an deinen Spielen den ersten Teil deines Namens und den Anfangsbuchstaben des nächsten. Hast du nur einen Namen, zeigen wir ihn ganz. Deinen Namen zeigen wir nur mit deiner Einwilligung, sonst steht dort „anonym“. Trikotnummer und Position zeigen wir nur neben deinem Namen. Hast du im Kader die Rolle „Kapitän“ oder „Co-Kapitän“, zeigen wir sie dort und in Aufstellungen neben deinem Namen, nie neben „anonym“.`,
        // The names stand in the public source code and in every published frontend image too, whose earlier versions
        // keep a removed one.
        organisers: `Ebenfalls nur mit Einwilligung zeigen wir die Vornamen der Personen, die die Liga organisieren. Sie stehen auf der Startseite, unter „${COPY.page.about}“, im öffentlichen Quellcode der Website und in ihren veröffentlichten Programmpaketen. Widerruft jemand von ihnen, entfernen wir den Namen von der Website und aus dem aktuellen Quellcode. Frühere Versionen des Quellcodes und schon veröffentlichte Programmpakete behalten ihn.`,
        media:
          "Fotos, Videos und Interviews, auf denen du zu erkennen bist, zeigen wir ebenfalls nur mit deiner Einwilligung, hier und auf dem Instagram-Kanal der Liga. Das Foto aus deinem Konto zeigen wir auch neben deinem Namen. Widerrufst du, entfernen wir alles davon.",
        // The Stufe is a squad row's; no referee record holds one.
        never:
          "Nie veröffentlichen wir Kontaktdaten, Geburtsdaten, Registrierungen, Kontaktpersonen, Antworten zu Einwilligungen, die Stufe im Kader, Schule und Honorar einer Schiedsrichterin oder eines Schiedsrichters und die Bemerkungen eines Spielberichts.",
      },
      recipients: {
        heading: "Empfänger",
        lead: "Außer uns und den oben genannten Personen erhalten deine Daten nur:",
        items: [
          "Hetzner Online GmbH, Nürnberg: unser Server;",
          "Cloudflare, Inc.: jede Anfrage und Turnstile;",
          "MongoDB, Inc.: die Datenbank und ihre Sicherungskopien, in Frankfurt am Main;",
          "Resend (Plus Five Five, Inc.): unsere E-Mails;",
          "Google Cloud EMEA Limited, Dublin (Google Workspace for Nonprofits): E-Mails an die Liga;",
          "die Anbieter der privaten Postfächer: Mitteilungen zum Zugang zur Verwaltung, dein Name, wenn eine deiner Einwilligungen endet, bei einem Widerruf für einen Sitz auch Team und Saison, und, wo ein Mitglied des Vereins sie dort liest, E-Mails an die Liga, ohne Vertrag zur Auftragsverarbeitung;",
          "WhatsApp Ireland Limited: die gewöhnliche App, ohne Vertrag zur Auftragsverarbeitung;",
          "die anderen Mitglieder unserer WhatsApp-Gruppen, in denen du bist: dein Name und deine Telefonnummer;",
          "Meta (Instagram, Threads), selbst verantwortlich: dein Name, Fotos, Videos und Interviews, soweit du es erlaubst, und Nachrichten an die Liga;",
          "GitHub, Inc., selbst verantwortlich: der öffentliche Quellcode der Website, ihre veröffentlichten Programmpakete und, meldest du uns dort eine Sicherheitslücke, deine Meldung mit deinem Konto bei GitHub.",
        ],
        transfers:
          "Daten, die in die Vereinigten Staaten gehen, übermitteln wir auf Grundlage des Angemessenheitsbeschlusses zum EU-US Data Privacy Framework (Art.\u00A045 DSGVO). Für Cloudflare gelten zusätzlich die Standardvertragsklauseln der Europäischen Kommission (Art.\u00A046 Abs.\u00A02 lit.\u00A0c DSGVO). Für Resend gelten sie ebenso. Google übermittelt in andere Länder ohne Angemessenheitsbeschluss auf Grundlage dieser Klauseln. Eine Kopie der Klauseln schicken wir dir auf Anfrage. Ein privates Postfach kann in einem Land ohne Angemessenheitsbeschluss liegen. Für diese Übermittlung gibt es keine geeigneten Garantien. Darüber hinaus geben wir keine Daten weiter, auch nicht an unsere Sponsoren.",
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
          {
            name: "Bewerbung",
            content: "Schule, Team, Kontaktpersonen",
            period: (bound: RetentionBounds) =>
              `${boundBy(formatNumber(bound.confirmationDays), "Tage")}, wenn nicht alle bestätigen; abgelehnt ${boundBy(formatNumber(bound.confirmationDays), "Tage")}; sonst bis zum Ende der Saison danach`,
          },
          // A seat's block holds the person's own confirmation and, beside it, their two consents.
          {
            name: "Kontaktpersonen",
            content: "Kontaktdaten, Geburtsdatum, Bestätigung, Einwilligungen",
            period: (bound: RetentionBounds) =>
              `${boundBy(formatNumber(bound.confirmationDays), "Tage")}, wenn unbestätigt oder abgelehnt; sonst bis zum Ende der Saison danach`,
          },
          { name: "WhatsApp-Gruppen", content: "Name, Telefonnummer", period: "bis dein Sitz endet oder du widerrufst" },
          {
            name: "Registrierung",
            content: "Name, Adresse, Geburtsdatum, Trikotnummer, Position, Stufe, Einwilligungen",
            period: (bound: RetentionBounds) =>
              `${boundBy(formatNumber(bound.confirmationDays), "Tage")}, wenn unbestätigt oder abgelehnt; sonst bis zur Aufnahme, längstens bis zum Ende der Saison`,
          },
          {
            name: "Registrierungslinks",
            content: "Team, Saison",
            period: "ohne Frist",
          },
          // A returning pupil's earlier squad rows stand until the season after their last.
          {
            name: "Kader und Aufstellungen",
            content: "Name, Adresse, Geburtsdatum, Trikotnummer, Position, Stufe, Rolle, Einwilligungen",
            period: "bis zum Ende der Saison nach deiner letzten im Kader",
          },
          {
            name: "Schiedsrichter",
            content: "Name, Kontaktdaten, Geburtsdatum, Schule, Honorar, Einwilligungen",
            period: (bound: RetentionBounds) =>
              `${boundBy(formatNumber(bound.confirmationDays), "Tage")} ab dem letzten Link, wenn unbestätigt; sonst bis du oder wir den Eintrag beenden`,
          },
          {
            name: "Teams und Spiele",
            content: "Ergebnisse, Tore, Karten, Notizen",
            period: "als Chronik der Liga; Namen darin nur, solange der Eintrag der Person besteht",
          },
          {
            name: "Freie Texte zu Spielen",
            content: "Gründe beim Ablehnen eines Termins und beim Eintragen einer Antwort, Bemerkungen",
            period: "bis zum Ende der Saison danach",
          },
          {
            name: "Gesperrte Adresse",
            content: "Adresse, Grund, Datum",
            period: (bound: RetentionBounds) => `bis zum Ende der ${boundBy(formatOrdinal(bound.banSaisons), "Saison")} danach`,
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
            name: "Anmeldung",
            content: "Adresse, Code; Zahl der angeforderten E-Mails je Adresse, pseudonymisiert",
            period: (bound: RetentionBounds) =>
              `Code ${boundBy(formatNumber(bound.code.minutes), "Minuten")}; E-Mails ${boundBy(formatNumber(bound.code.mailHours), "Stunde")}`,
          },
          {
            name: "Sitzungen",
            content: "Beginn, letzte Nutzung, Art der Anmeldung",
            period: (bound: RetentionBounds) => `${boundBy(formatNumber(bound.sessionDays), "Tage")} nach der letzten Nutzung`,
          },
          {
            name: "Adressänderung",
            content: "Beide Adressen",
            period: (bound: RetentionBounds) =>
              `jeder Link ${boundBy(formatNumber(bound.addressChangeLinkHours), "Stunden")}; Adressen bis zu ihrem Ende, der Rest ${boundBy(formatNumber(bound.addressChangeRetentionDays), "Tage")} danach`,
          },
          {
            name: "Protokoll der Liga",
            content: "Wer was wann geändert hat, ohne Inhalte; beim Zugang die Adresse",
            period: (bound: RetentionBounds) => boundBy(monthsOf(bound.actionLogYears), "Monate"),
          },
          // The erasure journal is written as the server's own journald lines, kept nine days.
          {
            name: "Protokolle des Servers",
            content:
              "Aufrufe, Anmeldungen; Löschungen, Widerrufe und Widersprüche mit der Nummer des Eintrags, bei Kontaktpersonen auch dem Tag der Bestätigung",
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
            name: "Nachrichten auf WhatsApp, Instagram und Threads",
            content: "Absender, Inhalt, Anhänge",
            period: "bis ihr Anliegen erledigt ist",
          },
          { name: "Turnstile bei Cloudflare", content: "Signale deines Browsers beim Absenden eines Formulars", period: "7\u00A0Tage" },
        ],
      },
      erasure: {
        heading: ERASURE,
        text: "Löschen wir Daten, auf deinen Wunsch oder nach ihrer Frist, verschwinden sie sofort aus der Datenbank. Aus den Sicherungskopien verschwinden sie nach etwa 8\u00A0Tagen. Spielen wir eine ältere Sicherung ein, löschen wir sie erneut.",
        remainsLead: "Es bleiben:",
        /**
         * What outlives a deletion, beside the stores `remainsBounded` names; no sweep deletes the address's mail rows,
         * which it may still be owed under another role, so they keep the row „Unsere E-Mails“'s period.
         */
        remains: (deliveryDays: number, anchorHours: 1, outboxDays: number) => [
          "von deinen E-Mails an uns die Kopien im Postfach des Mitglieds des Vereins, an das wir sie weiterleiten, bis wir sie dort auf deine Anfrage löschen;",
          "von deinen Nachrichten an uns auf Instagram und Threads die Kopien bei Meta, solange Meta sie behält;",
          "was Cloudflare von deinen Aufrufen aufzeichnet, solange Cloudflare es behält;",
          "von deinen Nachrichten auf WhatsApp, was WhatsApp und die anderen Mitglieder unserer WhatsApp-Gruppen davon behalten;",
          "deine Meldung einer Sicherheitslücke bei GitHub;",
          "nach der Zusage zu einer Bewerbung oder nach deinem Widerspruch der Link aus deiner E-Mail und der Tag deiner Antwort, ohne Namen und Adresse, längstens bis zum Ende der Saison danach;",
          "die E-Mail mit dem Link zur Löschung, bis der Link abläuft;",
          `unsere Nachricht über die Löschung, höchstens ${boundBy(formatNumber(deliveryDays), "Tage")};`,
          `deine Adresse, pseudonymisiert, ${boundBy(formatNumber(anchorHours), "Stunde")} lang;`,
          "Mitteilungen zum Zugang zur Verwaltung, die andere schon erhalten haben, und die Mitteilung an die Verwaltung, dass du widerrufen oder dein Konto gelöscht hast;",
          "die Hälfte deines Honorars in E-Mails, die Kontaktpersonen schon erhalten haben;",
          "dein Name und deine Telefonnummer in unseren WhatsApp-Gruppen, bis wir dich daraus entfernen;",
          "dein Name auf Instagram und Fotos, Videos und Interviews von dir, bis wir sie entfernen;",
          "freie Texte, die nicht unter deiner Adresse stehen;",
          `nach einer Löschung nach ihrer Frist unsere E-Mails an deine Adresse: ihr Inhalt bis zum Versand, der Rest ${boundBy(formatNumber(outboxDays), "Tage")} danach;`,
          `nach einer Änderung deiner Adresse eine noch offene E-Mail zu deinem Passkey an die alte Adresse, bis ${boundBy(formatNumber(outboxDays), "Tage")} nach ihrem Versand oder dem letzten Versuch.`,
        ],
        // The stores that outlive a deletion whose period a row of the table states.
        remainsBounded:
          "Bis zu ihren Fristen unter „Speicherdauer“ bleiben außerdem unsere E-Mails bei Resend, deine E-Mails an uns bei Google, deine Nachrichten auf WhatsApp, Instagram und Threads, die Protokolle des Servers und eine Sperre deiner Adresse.",
        log: (logYears: number) =>
          `Was die Verwaltung an den Daten der Liga ändert, halten wir ${boundBy(monthsOf(logYears), "Monate")} im Protokoll der Liga fest. Ebenso halten wir fest, was Kontaktpersonen und Schiedsrichter für andere ändern, und die Löschung von Einträgen. Ein Eintrag sagt, wer es war, was geschah und wann, ohne alten oder neuen Inhalt. Beim Zugang zur Verwaltung steht darin die Adresse der genannten Person, auch wenn der Zugang nie galt. Die Verwaltung steht darin mit ihrer Adresse, alle anderen ohne Namen und Adresse. Zu einer Löschung stehen dort, wer sie veranlasst hat, und ein Verweis auf die Anfrage. Löschen wir deine Daten, ersetzt ein fester Vermerk deine Adresse.`,
      },
      rights: {
        heading: "Deine Rechte",
        text: (mail: TextLink<Words>) =>
          [
            "Du hast das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung und Datenübertragbarkeit (Art.\u00A015 bis 18 und 20 DSGVO). Eine Einwilligung widerrufst du jederzeit für die Zukunft, in deinem Konto oder per E-Mail. Was bis dahin geschah, bleibt rechtmäßig. Für alles genügt eine formlose E-Mail an ",
            mail,
            ".",
          ] as const,
        /** The Art. 21 DSGVO objection, set apart as Art. 21 (4) asks; a callout's text holds no link, so it names the address. */
        objection: {
          title: "Recht auf Widerspruch",
          text: `Jeder Verarbeitung auf Grundlage von Art.\u00A06 Abs.\u00A01 lit.\u00A0f DSGVO kannst du aus Gründen deiner besonderen Situation widersprechen (Art.\u00A021 DSGVO); eine E-Mail an ${KONTAKT_EMAIL} genügt.`,
        },
        closing:
          "Automatisierte Entscheidungen im Sinne von Art.\u00A022 DSGVO treffen wir nicht. Einen Datenschutzbeauftragten haben wir nicht bestellt. Beschweren kannst du dich bei einer Datenschutzaufsichtsbehörde, für uns beim Hessischen Beauftragten für Datenschutz und Informationsfreiheit, Postfach 3163, 65021 Wiesbaden.",
      },
    },

    /** The day the notice's or the terms' words took effect, under the page's title. */
    asOf: (day: CalendarDay) => `Stand: ${formatDateLong(day)}`,

    terms: {
      scope: {
        heading: "Geltung",
        photo: "Diese Bedingungen gelten für das Foto, das du in deinem Konto von dir hochlädst.",
        logo: "Sie gelten ebenso für das Logo, das eine Kontaktperson für ihr Team hochlädt, mit „Logo“ an Stelle von „Foto“.",
      },
      forbidden: {
        heading: "Nicht erlaubt",
        lead: "Dein Foto darf nicht zeigen:",
        items: [
          "Nacktheit oder sexuelle Inhalte",
          "Beleidigungen, Drohungen oder Hetze",
          "andere Personen",
          "Inhalte, an denen du keine Rechte hast",
        ],
      },
      licence: {
        heading: "Rechte am Foto",
        text: `Du räumst dem ${VEREIN_NAME} das einfache, unentgeltliche Recht ein, dein Foto auf dieser Website und auf Instagram öffentlich zu zeigen, solange es dort steht. Du versicherst, dass du dieses Recht einräumen darfst.`,
      },
      consequences: {
        heading: "Folgen",
        text: (saisons: number) =>
          `Bei einem schweren oder wiederholten Verstoß können wir deine E-Mail-Adresse für ${boundBy(formatNumber(saisons), "Saisons")} auf der Sperrliste eintragen. ${BAN_EFFECT}`,
      },
    },

    legalNotice: {
      provider: { heading: "Anbieter", name: VEREIN_NAME, address: VEREIN_ADDRESS },
      representation: {
        heading: "Vertretung",
        rule: `Je ${boundBy(formatNumber(VORSTAND_JOINTLY), "Mitglieder")} des Vorstands vertreten den Verein gemeinsam:`,
        member: (name: string, amt: string) => `${name}, ${amt}`,
      },
      /** Before the league's address, which the page sets as a link after it. */
      contact: { heading: "Kontakt", lead: "E-Mail: " },
      register: { heading: "Registereintrag", entry: VEREINSREGISTER },
      /** Before the repository's link, which the page sets after it under `link`. */
      licence: { heading: "Lizenz", lead: "Der Quellcode dieser Website steht unter der Elastic License 2.0: ", link: "Quellcode auf GitHub" },
    },
  },

  bewerbung: {
    end: {
      /** The landing's band alike, so the two pages say one thing of an upcoming window. */
      opensOn: (day: CalendarDay) => `Das Bewerbungsfenster öffnet am ${formatDateLong(day)}`,
      /** A paused window alike, the visitor being able to do nothing about either, and the landing's band, as `opensOn`. */
      closed: "Das Bewerbungsfenster ist gerade geschlossen",
      /** The season's Übersicht, once its window will not open again. */
      passed: "Das Bewerbungsfenster ist geschlossen.",
      over: "Die Saison ist vorbei",
      none: "Keine Bewerbung für diese Saison",
      /** The outcome replacing the form, a replayed press alike. */
      submitted: "Bewerbung abgeschickt",
    },
  },

  /**
   * The registration form's page, `ROUTES.registrierung`, beside the form's own words (`PUBLIC_COPY.registrierung`):
   * what a pupil reads before typing, and a status card's title for each state where no form stands.
   */
  registrierung: {
    /** Shown to a nominee alone, whose squad entry stands outside the squad's cap. */
    nominee: "Du wirst nachnominiert und spielst nur, wenn deinem Team sonst jemand fehlt.",
    /** The season's Übersicht, since no public page leads to the form. */
    linkFromTeam: "Den Registrierungslink bekommst du von deinem Team.",
    /**
     * The Art. 21 DSGVO objection, read before anything is typed, in the one wording the first-contact mail closes on,
     * around the league's address, which the page sets as a link.
     */
    objection: (link: TextLink<string>) => objectionRight(link),
    end: {
      /** The outcome replacing the form, a replayed press alike: the title is what the pupil does next, its word joiner keeping „E-Mail“ whole where Anton has no non-breaking hyphen. */
      submitted: "Bestätige deine Registrierung per E-\u2060Mail",
      /** A paused link, as `bewerbung.end.closed` words a paused window; an ended season reads `bewerbung.end.over`. */
      closed: "Die Registrierung ist gerade geschlossen",
      /** The season's Übersicht, as `bewerbung.end.passed`. */
      passed: "Die Registrierung ist geschlossen.",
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
       * A seat in an application, one text for all: it names no submitter, the form recording none, and no school, which
       * anyone sending the form types, as the application's mails name none.
       */
      named: (saison: string, seats: Words) =>
        `Du bist in der Bewerbung für die ${COPY.shared.saisonNameBound(saison)} als ${textOf(seats)} genannt.`,
      /** Seated by the league on a team's season, with no application. */
      saisonRow: (team: Words, saison: string, seats: Words) =>
        `Die Liga hat dich für ${textOf(team)} in der ${COPY.shared.saisonNameBound(saison)} als ${textOf(seats)} eingetragen.`,
    },
    stored: "Wir speichern deinen Namen, deine Kontaktdaten und dein Geburtsdatum längstens bis zum Ende der Saison danach.",
    /** The same on a closed row, whose seat no confirmation filled, so no birthdate stands on it. */
    closedStored: "Wir speichern deinen Namen und deine Kontaktdaten längstens bis zum Ende der Saison danach.",
    /** At the birthdate's field, by the seat's floor: Art. 13 asks the purpose where the date is asked. */
    ageCheck,
    /** The seat's own last day: an application goes whole when one of its seats lapses. */
    bewerbungDeadline: (until: CalendarDay) => runsText(bewerbungDeadline(formatDateLong(until))),
    /** At the objection's control, read before the press, by the record the seat stands on. */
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
    opening: SCHIEDSRICHTER_OPENING,
    stored: SCHIEDSRICHTER_STORED,
    /** What an objection does, the objection's question's sentence: it erases the entry at once, as a seat's empties the seat. */
    objectionEffect: OBJECTION_DELETES_ENTRY,
    /** The last words of the page's first paragraph, around the privacy notice's title, which the page sets as its link. */
    more,
  },

  /** The fixed text of a pupil's confirmation page, built as `kontaktConfirmation` is. */
  registrierungConfirmation: {
    opening: (team: Words, saison: string) =>
      `Du hast dich über den Link von ${textOf(team)} für den Kader in der ${COPY.shared.saisonNameBound(saison)} registriert.`,
    // Admitted, the pupil's data stands on their squad rows, which the erasure sweep keeps until the season after the
    // last: the privacy notice's „Kader und Aufstellungen“ row in its own words.
    stored:
      "Wir speichern deinen Namen, deine E-Mail-Adresse, dein Geburtsdatum und, wenn du sie angegeben hast, Trikotnummer, Position und Stufe, längstens bis zum Ende der Saison nach deiner letzten im Kader.",
    ageCheck,
    deadline: (until: CalendarDay) => runsText(registrierungDeadline(formatDateLong(until))),
    more,
    /** The done card's title; the link opened again titles it with the day (`COPY.shared.end.doneOn`). */
    confirmed: "Registrierung bestätigt",
  },

  /**
   * Each listed page's meta description, by its route key: exactly one for every row `ROUTES` lists and none for any
   * other, and a description set nowhere is not inherited from the root either.
   */
  description: {
    home: COPY.brand.description,
    about: `Wer in der ${COPY.brand.name} spielt, nach welchen Regeln und wofür, und wer die Liga organisiert.`,
    saison: (saison: string) =>
      `Der Stand der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}: Bewerbung, Spielplan, Spieltage und K.-o.-Runde.`,
    spielplan: (saison: string) =>
      `Alle Spiele der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}, Spieltag für Spieltag, mit Datum, Uhrzeit und Ort.`,
    tabelle: (saison: string) =>
      `Die Tabelle der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}: jede Gruppe mit Spielen, Toren und Punkten.`,
    teams: (saison: string) => `Alle Teams der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}, mit Gruppe und Kader.`,
    team: (team: string, saison: string) => `${team} in der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}: Stand, Spiele und Kader.`,
    kORunde: (saison: string) => `Die K.-o.-Runde der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}: der K.-o.-Baum bis zum Finale.`,
    torschuetzen: (saison: string) => `Die Torschützen der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}, nach Toren geordnet.`,
    spiel: (team1: Words, team2: Words, saison: string) =>
      `${COPY.page.spiel(team1, team2)} in der ${COPY.shared.saisonName(saison)} der ${COPY.brand.name}: Termin, Ort, Ergebnis und Aufstellungen.`,
    contact: `Die ${COPY.brand.name} erreichst du per E-Mail, auf Instagram und auf Threads.`,
    sponsors: `Die Sponsoren der ${COPY.brand.name}, und wie du die Liga unterstützen kannst.`,
    legalNotice: `Anbieterkennzeichnung der ${COPY.brand.name} nach §\u00A05 DDG.`,
    privacyNotice: `Welche Daten die ${COPY.brand.name} verarbeitet, auf welcher Grundlage und wie lange.`,
    terms: `Die Regeln der ${COPY.brand.name} für eigene Fotos und die Logos der Teams.`,
    sitemap: `Alle Seiten der ${COPY.brand.name} auf einen Blick.`,
  } satisfies Record<ListedRoute, string | ((...names: never) => string)>,
});
