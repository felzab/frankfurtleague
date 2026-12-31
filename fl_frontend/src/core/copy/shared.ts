import {
  ADDRESS_CHANGES,
  AFTER,
  BEWERBUNGEN,
  boundBy,
  catalogue,
  DATE_OPEN,
  EFFECTIVE_FROM,
  GRANT,
  GRUPPE,
  K_O_RUNDE,
  KONTAKT_SEAT_LABEL,
  KONTAKTPERSONEN,
  lineOf,
  LOCK,
  NIEDERLAGE,
  NOMINEE_FROM,
  NONE,
  OWNER_TIER,
  PRIVACY_NOTICE,
  REGISTRIERUNGEN,
  saisonName,
  saisonNameBound,
  SCHIEDSRICHTER,
  searchLabel,
  seatsText,
  SIEG,
  spieleNamed,
  SPIELER,
  spieltagName,
  textOf,
  VALID_UNTIL,
  VERB,
} from "../copy";
import {
  formatDate,
  formatDateLong,
  formatDateWithWeekday,
  formatErgebnis,
  formatList,
  formatNumber,
  formatOrdinal,
  formatTime,
} from "../format";

import type { Copy, LockReason, TextLink, Verb, Words } from "../copy";
import type { CalendarDay, Pair, TimeOfDay } from "../format";
import type {
  FLActionLogPageSize,
  FLAufstellungFormation,
  FLAustrittType,
  FLKontaktSeat,
  FLSaisonPhase,
  FLSchulform,
  FLSpielerRolle,
  FLSpielSide,
  FLTrikotFarbe,
} from "../generated/client/types";

const infinitive = (verb: Verb): string => `${VERB[verb].charAt(0).toLowerCase()}${VERB[verb].slice(1)}`;
const ELFMETERSCHIESSEN = "Elfmeterschießen";
// A no-break space, so a narrow row never parts the mark.
const AFTER_ELFMETERSCHIESSEN = "n.\u00A0E.";
const SIGN_IN = "Anmeldung";
const KADER = "Kader";
const FORMATION = "Formation";
const ENTRY = "Eintrag";
const startelfCount = (count: number, max: number) => `Startelf ${formatNumber(count)} von ${formatNumber(max)}`;
const DELETED = "Gelöscht";
const SAVED = "Gespeichert";
const RETIRED = "Stillgelegt";
const SENT = "Gesendet";
const DECLINED = "Abgelehnt";
const DEREGISTERED = "Ausgetragen";
const AGREED = "Zugesagt";
const EXPIRED = "Abgelaufen";
const FILTER = "Filter";
const PHOTO = "Foto";
const ofTotal = (count: number, total: number) => `${formatNumber(count)} von ${formatNumber(total)}`;
const onDay = (day: CalendarDay) => `am ${formatDate(day)}`;
/** What a lock line says is locked, where „Gesperrt“ alone would read as the person's ban or as the whole match. */
const lockOpening = (reasons: readonly LockReason[]) => {
  if (reasons.includes("confirmed") || reasons.includes("sinceEnd")) return "Angaben gesperrt";
  return reasons.includes("untilStart") ? "Ergebnis gesperrt" : "Gesperrt";
};

const SOMETHING_WRONG = "Etwas ist schiefgelaufen";

/** The words more than one audience reads. */
export const COPY = catalogue({
  shared: {
    verb: VERB,
    withObject: (object: Copy, verb: Verb) => `${object} ${infinitive(verb)}`,
    line: (parts: readonly (Words | null)[]) => lineOf(parts.map((part) => (part === null ? null : textOf(part)))),

    unit: {
      euro: "€",
      minute: "Min.",
    },

    /** A field's one message line: what is expected, never the field's name. */
    field: {
      required: "Pflichtfeld",
      maxChars: (count: number) => `Höchstens ${boundBy(formatNumber(count), "Zeichen")}`,
      minChars: (count: number) => `Mindestens ${boundBy(formatNumber(count), "Zeichen")}`,
      format: (example: Copy) => `Format: ${example}`,
      // A reserved domain, so no reader takes the example for the address the league expects.
      exampleAddress: "name@example.com",
      // A name's examples, by the box, each within the backend's name pattern: letters, hyphens, apostrophes and spaces.
      exampleFirstName: "Anna",
      exampleLastName: "Weber",
      // Within a shirt number's 1 to 30 too.
      exampleDigits: "12",
      // A reserved domain, as the address example's is.
      exampleUrl: "https://example.com",
      /** The example a phone box's message names, from the Federal Network Agency's range for media use. */
      examplePhone: "069 90009123",
      between: (from: number, to: number) => `Zwischen ${formatNumber(from)} und ${formatNumber(to)}`,
      // No noun: the box's label says what is counted.
      max: (count: number) => `Höchstens ${formatNumber(count)}`,
      min: (count: number) => `Mindestens ${formatNumber(count)}`,
      without: (thing: Copy) => `Ohne ${thing}`,
      earliest: (day: CalendarDay) => `Frühestens ${formatDate(day)}`,
      latest: (day: CalendarDay) => `Spätestens ${formatDate(day)}`,
      taken: "Schon vergeben",
      // Why a write refuses a typed address.
      barred: "Auf der Sperrliste",
      ofAdministration: "Gehört zur Verwaltung",
      onFile: "Schon hinterlegt",
      onlyInKonto: "Nur im Konto",
    },

    /** What a refusal the catalogue words no sentence for reads, and every failure that is no refusal. */
    failure: {
      /** An error page's title and a box's message; the edge's outage page types it by hand, so a rewording is made there too. */
      unnamed: SOMETHING_WRONG,
      unexpected: `${SOMETHING_WRONG}. Versuch es erneut.`,
      stale: "Die Seite ist nicht mehr aktuell. Lade sie neu.",
      signInExpired: "Deine Anmeldung ist abgelaufen. Melde dich neu an.",
      /** Any limit on tries, whose first sentence the edge's refusal page types by hand. */
      tooManyAttempts: "Zu viele Versuche. Versuch es später erneut.",
      accessGone: "Dein Zugang zur Verwaltung besteht nicht mehr.",
    },
    saved: SAVED,
    retired: RETIRED,

    state: {
      active: "Aktiv",
      confirmed: "Bestätigt",
      unconfirmed: "Unbestätigt",
      /** A confirmed referee whose licence nobody has seen, or whose last day has passed. */
      withoutSchein: "Nicht geprüft",
      objected: "Widersprochen",
      erased: DELETED,
      expired: EXPIRED,
      agreed: AGREED,
      /** A club's decline and a referee's alike; a match called off reads as its event, „Ausgefallen“. */
      declined: DECLINED,
      nominee: "Nachnominiert",
      /** A squad row the league has not released, whose pupil no line-up may name. */
      notReleased: "Nicht freigegeben",
      /** A turned-down date proposal: the fixture keeps its date. */
      kept: "Termin bleibt",
      linkSent: SENT,
      linkNotSent: "Nicht gesendet",
    },
    expiredOn: (day: CalendarDay) => `${EXPIRED} ${onDay(day)}`,
    answerBy: (day: CalendarDay) => `Antwort bis ${formatDate(day)}`,
    onDay,
    afterConfirmation: "Erst nach Bestätigung",
    afterHandover: `Erst nach Übergabe der ${OWNER_TIER}`,
    reason: "Grund",
    note: "Notiz",
    ofTotal,
    /** The description of a free text others read, by mail, in the log or on a page, so it names nobody it may not concern. */
    noNames: "Ohne Namen, denn andere lesen den Text.",
    /** Under a birth date: the youngest age the write takes for whoever it names. */
    ageFloor: (age: number) => `Ab ${boundBy(formatNumber(age), "Jahren")}`,

    photo: PHOTO,
    photos: "Fotos",
    logo: "Logo",
    photoOf: (name: Words) => `${PHOTO} von ${textOf(name)}`,
    logoOf: (name: Words) => `Logo von ${textOf(name)}`,
    /** A chosen file the browser cannot decode as a picture. */
    unreadablePicture: "Diese Datei ist kein lesbares Bild.",
    viewer: {
      alt: (place: number, total: number) => `${PHOTO} ${ofTotal(place, total)}`,
    },
    pictureReason: {
      person: "Person ohne Einwilligung",
      sexual: "Nacktheit oder sexuelle Inhalte",
      abuse: "Beleidigung oder Hetze",
      other: "Unpassendes oder fremdes Bild",
    },
    termsLine: (terms: TextLink) => ["Mit dem Hochladen akzeptierst du die ", terms, "."] as const,

    administration: "Verwaltung",
    owner: OWNER_TIER,
    payment: "Honorar",
    mietpreis: "Mietpreis",

    email: "E-Mail",
    emailAddress: "E-Mail-Adresse",
    nothingAtAddress: "Unter dieser Adresse steht nichts.",
    link: "Link",
    copyLink: "Link kopieren",
    calendar: {
      trigger: "Kalender-Abo",
      subscribe: "Abonnieren",
      notice: "Ein geänderter Termin kommt oft erst am nächsten Tag an.",
    },
    addressChange: {
      change: "Änderung",
      current: "Bisherige E-Mail-Adresse",
      new: "Neue E-Mail-Adresse",
      previousStays: "Die bisherige Adresse bleibt.",
    },
    preview: "Vorschau",
    passkey: "Passkey",
    passkeys: "Passkeys",

    address: {
      title: "Adresse",
      street: "Straße",
      houseNumber: "Nr.",
      postcode: "PLZ",
      district: "Stadtteil",
      city: "Stadt",
      cityDefault: "Frankfurt am Main",
      postcodeExample: "60438",
      houseNumberExample: "12a",
      // A venue or a school without a house number stores it blank, which leaves no space before the line's comma.
      streetWithHouseNumber: (street: string, houseNumber: string) => (houseNumber === "" ? street : `${street} ${houseNumber}`),
      addressLine: (street: Copy, postcode: string, city: string) => `${street}, ${postcode} ${city}`,
    },

    /** The toast titles; a toast carries no body. */
    toast: {
      copied: "Kopiert",
      linkSent: "Link gesendet",
      /** An act's note where it mailed a person their link. */
      sentTo: (address: string) => `An ${address} gesendet`,
      othersSignedOut: "Alle anderen abgemeldet",
      /** A done act, by its verb, where its answer brings no note of its own. */
      done: {
        remove: "Entfernt",
        withdraw: "Zurückgezogen",
        discard: "Verworfen",
        delete: DELETED,
        activate: "Aktiviert",
        enter: "Eingetragen",
        handOver: "Übergeben",
        replace: "Ersetzt",
        upload: "Hochgeladen",
        report: "Gemeldet",
        swap: "Getauscht",
        create: "Angelegt",
        reactivate: "Reaktiviert",
        deregister: DEREGISTERED,
        agree: AGREED,
        adopt: "Übernommen",
        save: SAVED,
        retire: RETIRED,
        admit: "Aufgenommen",
        release: "Freigegeben",
        send: SENT,
        decline: DECLINED,
        accept: "Angenommen",
        set: "Gesetzt",
        rename: "Umbenannt",
        setUp: "Eingerichtet",
      } satisfies Partial<Record<Verb, string>>,
    },

    /** The spinner's accessible name; a busy button keeps its own label. */
    loading: "Lädt",

    empty: {
      search: (plural: Copy) => `Keine ${plural} für diese Suche.`,
      filter: (plural: Copy) => `Keine ${plural} für diese Filter.`,
      none: (plural: Copy) => `Noch keine ${plural}.`,
      /** For a masculine or neuter noun: „Noch kein Kader.“ */
      noneOne: (noun: Copy) => `Noch kein ${noun}.`,
      /** A list of open work holding none: nothing is waiting, where `none` would say something is still to come. */
      nothingOpen: "Nichts offen.",
      /** A run's list a person left every row out of: the records stand, where `none` would say there are none yet. */
      skipped: (plural: Copy) => `Alle ${plural} übersprungen.`,
      /** A closed record's list holding none, where `none` would say one is still to come. */
      unrecorded: (plural: Copy) => `Keine ${plural} eingetragen.`,
      /** For a masculine or neuter noun: „Kein Kader eingetragen.“ */
      unrecordedOne: (noun: Copy) => `Kein ${noun} eingetragen.`,
      /** The list of a season whose people are deleted. */
      deleted: "Nicht mehr gespeichert.",
    },
    search: (plural: Copy) => searchLabel(plural),
    /** „Treffer“ is one noun for the singular and the plural; a search finding none says `empty.search`. */
    searchCount: (count: number) => `${boundBy(formatNumber(count), "Treffer")} für diese Suche.`,

    /** „Passkey löschen?“: a confirmation asks with the verb its button carries. */
    question: (object: Copy, verb: Verb) => `${object} ${infinitive(verb)}?`,
    back: "Zurück",
    close: "Schließen",

    end: {
      doneOn: (done: Copy, day: CalendarDay) => `${done} am ${formatDateLong(day)}`,
      /** The edge's refusal and outage pages type it by hand, so a rewording here is made there too. */
      toHome: "Zur Startseite",
      toAccount: "Zum Konto",
      toOverview: "Zur Übersicht",
    },

    toSpiel: "Zum Spiel",
    toTeam: "Zum Team",
    entry: ENTRY,
    /** A fact nobody has entered, where a sentence names it in words rather than a glyph. */
    notProvided: "Nicht hinterlegt",
    /** A value not there yet: a glyph, not a word. */
    noValue: "–",
    until: (day: CalendarDay) => `bis ${formatDate(day)}`,
    validUntil: (day: CalendarDay) => `${VALID_UNTIL} ${formatDate(day)}`,
    /** The day from which a pupil's registration in a club is a Nachnominierung. */
    nomineeFrom: (day: CalendarDay) => `${NOMINEE_FROM} ${formatDate(day)}`,
    start: "Beginn",
    /** A pupil or a referee whose consent publishes no name, or one erased since. */
    anonymous: "anonym",
    /** A list's entry naming nobody, the same word opening the entry. */
    nobody: "Anonym",
    /** Between a pairing's two sides where no score stands between them: a glyph, not a word. */
    versus: "–",
    overview: "Übersicht",
    switchRole: "Ansicht wechseln",
    loadMore: `Weitere ${50 satisfies FLActionLogPageSize} laden`,
    kORunde: K_O_RUNDE,
    kOBaum: "K.-o.-Baum",
    phase: {
      gruppenphase: "Gruppenphase",
      achtelfinale: "Achtelfinale",
      viertelfinale: "Viertelfinale",
      halbfinale: "Halbfinale",
      finale: "Finale",
    } satisfies Record<FLSaisonPhase, string>,
    spieltag: spieltagName,
    /** A knockout matchday where its phase spans several. */
    knockoutRound: (phase: Copy, position: number) => `${phase} (${formatNumber(position)})`,
    afterElfmeterschiessen: AFTER_ELFMETERSCHIESSEN,
    /** „n. E. (0:0)“, the goals before the shoot-out kept on its line. */
    afterElfmeterschiessenFrom: (tore: Pair) => `${AFTER_ELFMETERSCHIESSEN}\u00A0(${formatErgebnis(tore)})`,
    /**
     * The two routes out of a season, each in its three wordings: `label` names the record, `state` the club's
     * resulting state, `shorthand` the badge.
     */
    austritt: {
      disqualifikation: { label: "Disqualifikation", state: "Disqualifiziert", shorthand: "DQ" },
      rueckzug: { label: "Rückzug", state: "Zurückgezogen", shorthand: "RZ" },
    } satisfies Record<FLAustrittType, { label: string; state: string; shorthand: string }>,
    austrittOn: (label: Copy, day: CalendarDay) => `${label} ${onDay(day)}`,
    startelf: "Startelf",
    bank: "Bank",
    /**
     * The boxed mark after the name of a squad's Kapitän and its Co-Kapitän; its accessible name is the role's own,
     * `kader.rolleOption`.
     */
    rolleMark: { kapitaen: "C", co_kapitaen: "Co" } satisfies Record<FLSpielerRolle, string>,
    tore: "Tore",
    punkte: "Punkte",
    tiebreak: "Bei Punktgleichheit",
    tordifferenz: "Tordifferenz",
    direkterVergleich: "Direkter Vergleich",
    name: "Name",
    firstName: "Vorname",
    lastName: "Nachname",
    facts: {
      birthday: "Geburtsdatum",
      phone: "Telefon",
      school: "Schule",
      team: "Team",
      state: "Stand",
      received: "Eingegangen",
      before: "Bisher",
      after: AFTER,
      effectiveFrom: EFFECTIVE_FROM,
    },
    teamPair: { team1: "Team 1", team2: "Team 2" } satisfies Record<FLSpielSide, string>,
    bewerbung: "Bewerbung",
    ban: "Sperre",
    /** The rows an erasure counts beyond the entries `shared` and `page` name, `spiele` the matches to come a referee is booked for. */
    erasureCount: { addressChanges: "Laufende Adressänderungen", grant: GRANT, spiele: "Einsätze" },
    spieler: SPIELER,
    schiedsrichter: SCHIEDSRICHTER,
    schulen: "Schulen",
    kader: KADER,

    saisonPages: {
      gruppe: GRUPPE,
      /** The fixtures that ended with no result, in the words their events' consequence says them. */
      cancelled: (count: number) => (count === 1 ? "1\u00A0Spiel nicht gewertet" : `${boundBy(formatNumber(count), "Spiele")} nicht gewertet`),
      /** Hidden from a screen reader, which hears `cancelled`. */
      cancelledMark: (count: number) => `+${formatNumber(count)}`,
      /** A screen reader's words for the qualifying bar's tone, which the eye reads from its colour. */
      qualifies: { settled: `Reicht für die ${K_O_RUNDE}`, level: "Geteilter Platz" },
    },

    help: "Hilfe",
    /** The ⓘ beside a card's title, which tells one card's from the next to a screen reader. */
    helpOn: (subject: Words) => `Hilfe zu ${textOf(subject)}`,
    /** A combo box's button opening its list, whether or not the box takes free text. */
    showSuggestions: "Vorschläge anzeigen",
    filter: FILTER,
    filterCount: (count: number) => `${FILTER} (${formatNumber(count)})`,
    done: "Fertig",
    saison: "Saison",
    /** A season by its id, which is its year and so takes no thousands separator. */
    saisonName,
    /** Joined by a no-break space, so a line binding a label to it („Gültig bis Saison 2027“) never ends on „Saison“. */
    saisonNameBound,

    /** The bot check's one failure a person can act on; one that did not load or reach Cloudflare is `failure.unexpected`. */
    botCheck: "Die Prüfung, dass du ein Mensch bist, fehlt.",
  },

  /** Each page's own name, keyed by its `ROUTES` key; a name several pages share is one entry, keyed by its noun. */
  page: {
    spielplan: "Spielplan",
    tabelle: "Tabelle",
    teams: "Teams",
    spielSearch: "Spielsuche",
    spiel: (team1: Words, team2: Words) => `${textOf(team1)} vs. ${textOf(team2)}`,
    about: "Über die Liga",
    contact: "Kontakt",
    sponsors: "Sponsoren",
    legalNotice: "Impressum",
    privacyNotice: PRIVACY_NOTICE,
    terms: "Nutzungsbedingungen",
    /** The rules page's footer entry and tab, its heading being the agreement's own, „Wettbewerbs- und Fußballordnung“. */
    spielordnung: "Spielordnung",
    guideKontakt: "Leitfaden für Kontaktpersonen",
    guideSpieler: "Leitfaden für Spielerinnen und Spieler",
    guideSchiedsrichter: "Leitfaden für Schiedsrichterinnen und Schiedsrichter",
    signIn: VERB.signIn,
    accountSignIn: SIGN_IN,
    accountSecurity: "Sicherheit",
    accountEntries: "Deine Einträge",
    adminSaisons: "Saisons",
    spiele: "Spiele",
    adminSpielorte: "Spielorte",
    adminSchiedsrichter: SCHIEDSRICHTER,
    adminBewerbungen: BEWERBUNGEN,
    adminBewerbungenBulk: "Sammel-Zusage",
    adminSpieler: SPIELER,
    registrierungen: REGISTRIERUNGEN,
    teamKader: KADER,
    adminAdministrators: "Administratoren",
    adminBanList: "Sperrliste",
    adminReports: "Meldungen",
    adminErasures: "Löschungen",
    adminWithdrawals: "Widerrufe",
    adminAddressChanges: ADDRESS_CHANGES,
    adminMails: "E-Mails",
    adminActionLog: "Protokoll",
    addressChangeConfirmation: "E-Mail-Adresse ändern",
    entryConfirmation: `${ENTRY} ${infinitive("confirm")}`,
    registrierungConfirmation: "Registrierung bestätigen",
    accountErasure: "Konto löschen",
    registrierung: "Registrierung",
    bewerbung: (saison: string) => `Bewerbung ${saisonName(saison)}`,
  },

  /** A club's fields, one word each wherever a person meets them. */
  team: {
    kontakte: KONTAKTPERSONEN,
    seatName: KONTAKT_SEAT_LABEL,
    seat: "Sitz",
    /** To their holder, or of them in a sentence. */
    seatsHeld: (seats: readonly FLKontaktSeat[]) => seatsText(seats),
    /** A row's line or a dialog's lead. An emptied seat holds no address, an erased one no day. */
    seatLine: (seats: readonly FLKontaktSeat[], address: string | null = null, day: Copy | null = null) =>
      lineOf([seatsText(seats, KONTAKT_SEAT_LABEL), address, day]),
    seatEmpty: "Niemand",
    teamName: "Teamname",
    fullName: "Vollständiger Name",
    shorthand: "Kürzel",
    /** By the length the backend fixes a club's code at. */
    shorthandDescription: (length: number) => boundBy(formatNumber(length), "Buchstaben"),
    shorthandFixed: "Vergeben, als das Team angelegt wurde",
    /** No real club's code, so no reader takes it for one. */
    shorthandExample: "ABC",
    schulform: "Schulform",
    /** The school authority's own wording, so a `G8` or a `G9` stays in the label rather than being spelled out. */
    schulformOption: {
      gymnasium_g8: "Gymnasium (G8)",
      gymnasium_g9: "Gymnasium (G9)",
      gesamtschule: "Gesamtschule",
      privatschule_g8: "Privatschule (G8)",
      privatschule_g9: "Privatschule (G9)",
      oberstufengymnasium: "Oberstufengymnasium",
      berufliches_gymnasium: "Berufliches Gymnasium",
    } satisfies Record<FLSchulform, string>,
    website: "Website",
    gruppe: "Gruppe",
    trikotFarbe: "Trikotfarbe",
    /** Each kit colour's name in the league's colour sheet. */
    trikotFarbeName: {
      schwarz: "Schwarz",
      weiss: "Weiß",
      grau: "Grau",
      braun: "Braun",
      bordeaux: "Bordeaux",
      rot: "Rot",
      koralle: "Koralle",
      orange: "Orange",
      gold: "Gold",
      gelb: "Gelb",
      limette: "Limette",
      hellgruen: "Hellgrün",
      gruen: "Grün",
      smaragd: "Smaragd",
      tuerkis: "Türkis",
      cyan: "Cyan",
      hellblau: "Hellblau",
      meerblau: "Meerblau",
      blau: "Blau",
      dunkelblau: "Dunkelblau",
      flieder: "Flieder",
      violett: "Violett",
      magenta: "Magenta",
      rosa: "Rosa",
    } satisfies Record<FLTrikotFarbe, string>,
    wunschfarbe: "Wunschfarbe",
    stufengroesse: "Größe der Stufe",
    trikotSet: "Vorhandene Trikotsätze",
    expectedKader: "Voraussichtliche Kadergröße",
    goodSpieler: "Davon ab Verbandsliga",
    wunschgegner: "Wunschgegner",
    /** The select in the Trainer's box, whose two other entries are `seatName`'s. */
    trainerAlso: {
      label: "Übernimmt zugleich",
      none: "Kein weiterer Sitz",
    },
    /** Of the team's registration link, once replaced or taken back. */
    linkVoidConsequence: "Der bisherige Link gilt nicht mehr.",
  },

  spielplan: {
    spieltage: "Spieltage",
    /** The referee's remarks in a match's report. */
    remarks: "Bemerkungen",
    /** A match without a day that something befell, which no day will come for. */
    neverDated: "Ohne Termin",
    when: (day: CalendarDay | null, time: TimeOfDay | null) =>
      day === null ? DATE_OPEN : time === null ? formatDateWithWeekday(day) : lineOf([formatDateWithWeekday(day), formatTime(time)]),

    /** A side the draw has not settled: its source short in the dashed plaque, and in full as its name. */
    quelle: {
      gruppeShort: (gruppe: string, platz: number) => `${gruppe}${formatNumber(platz)}`,
      gruppe: (gruppe: string, platz: number) => `${formatOrdinal(platz)} der Gruppe ${gruppe}`,
      siegerShort: (spiel: number) => `S${formatNumber(spiel)}`,
      sieger: (spiel: number) => `Sieger von ${spieleNamed([spiel])}`,
      verliererShort: (spiel: number) => `V${formatNumber(spiel)}`,
      verlierer: (spiel: number) => `Verlierer von ${spieleNamed([spiel])}`,
      /** A side with neither a club nor a source yet. */
      open: "Noch offen",
    },

    sonderereignis: {
      label: "Sonderereignis",
      none: NONE,
      ausgefallen: "Ausgefallen",
      nichtantreten: (team: Words) => `${textOf(team)} nicht angetreten`,
      /** A no-show's chip in a match row, whose struck side names the club. */
      nichtantretenChip: "Nicht angetreten",
      abgebrochen: "Abgebrochen",
      annulliert: "Annulliert",
      /** A played match the league declared lost for a side, in the rules' verb, naming no body the league does not have. */
      spielverlust: "Von der Liga gewertet",
      /** What the event means for the result; a no-show's forfeit is the mail's alone, the callout standing under its score. */
      consequence: {
        notScored: "Das Spiel wird nicht gewertet.",
        nichtantreten: (opponent: Words) => `Das Spiel wird für ${textOf(opponent)} gewertet.`,
        abgebrochenScored: "Das Ergebnis wird gewertet.",
        abgebrochenOpen: "Die Wertung steht noch nicht fest.",
      },
    },

    fact: {
      spieltag: "Spieltag",
      date: "Datum",
      time: "Uhrzeit",
      spielort: "Spielort",
      spielortNote: "Hinweise zum Spielort",
      schiedsrichter: SCHIEDSRICHTER,
    },
    /** A match by its `spiel_nr`, „Spiel 35“. */
    number: (nr: number) => spieleNamed([nr]),

    ergebnis: "Ergebnis",
    spielbericht: "Spielbericht",
    scorers: "Torschützen",
    goal: "Tor",
    minute: "Minute",
    elfmeterschiessen: ELFMETERSCHIESSEN,
    /** The head over the two boxes taking each side's shoot-out goals alone, where „n. E.“ marks the sum. */
    elfmeterschiessenShort: "Elfm.",
    siegElfmeterschiessen: `${SIEG} im ${ELFMETERSCHIESSEN}`,
    niederlageElfmeterschiessen: `${NIEDERLAGE} im ${ELFMETERSCHIESSEN}`,
    /** Level knockout goals saved without a shoot-out leave the match undecided, and the bracket after it. */
    elfmeterschiessenMissing: "Ohne Elfmeterschießen steht kein Sieger fest.",
    /** Why the result's switch is closed: the Sonderereignis composes the result, or leaves the match without one. */
    bySonderereignis: "Folgt aus dem Sonderereignis",
    /** The chip of a match whose date its clubs, asked about it, have not both confirmed. */
    provisional: "Vorläufig",
    /** A venue or a referee booked too near another match, by the hours kept between two and that match's hour. */
    tooCloseTo: (hours: number, time: TimeOfDay) =>
      `Weniger als ${boundBy(formatNumber(hours), "Stunden")} Abstand zum Spiel um ${formatTime(time)}`,
    /** A row's result: the goals, and after a shoot-out each side's goals and shoot-out goals added, marked „n. E.“. */
    score: (tore: Pair, elfmeterschiessen: Pair | null) =>
      elfmeterschiessen === null ? formatErgebnis(tore) : `${formatErgebnis(tore, elfmeterschiessen)} ${AFTER_ELFMETERSCHIESSEN}`,
    wins: (team: Words, score: Copy) => `${textOf(team)} gewinnt ${score}`,
    drawn: (score: Copy) => `Unentschieden ${score}`,
    noErgebnis: "Noch kein Ergebnis",
    preview: (paarung: Copy, when: Copy, result: Copy | null) => lineOf([paarung, when, result]),

    answer: "Antwort",
    appointment: "Termin",
    vorschlag: "Vorschlag",
    proposed: (when: Copy) => `Vorschlag ${when}`,
    /** The administrator's note on a Zusage they enter for a party, how it reached the league; a decline's is `shared.reason`. */
    answerNote: "Begründung",
  },

  /** A squad row's fields, one word each wherever a person meets them. */
  kader: {
    full: "Der Kader ist voll",
    search: searchLabel(SPIELER),
    nummer: "Nummer",
    position: "Position",
    stufe: "Stufe",
    rolle: "Rolle",
    rolleOption: { kapitaen: "Kapitän", co_kapitaen: "Co-Kapitän" } satisfies Record<FLSpielerRolle, string>,
    deregistered: DEREGISTERED,
    nummerDouble: "Nummer doppelt",
    fromKader: "Aus dem Kader",
    deregisterConsequence: "Die Person steht in dieser Saison nicht mehr im Kader.",
  },

  aufstellung: {
    plural: "Aufstellungen",
    ofTeam: (team: Words) => `Aufstellung ${textOf(team)}`,
    /** Where no line-up stands, under a name that already says what is missing. */
    missing: "Fehlt",
    startelfCount,
    counts: (picked: number, starting: number, max: number) => lineOf([`${formatNumber(picked)} aufgestellt`, startelfCount(starting, max)]),
    rest: "Nicht aufgestellt",
    formation: FORMATION,
    /** Each formation the backend serves, its lines from the back, in their figures' order, and the choice of none. */
    formations: {
      "3-4-3": "3-4-3",
      "3-5-2": "3-5-2",
      "4-3-3": "4-3-3",
      "4-4-2": "4-4-2",
      "4-5-1": "4-5-1",
      "5-3-2": "5-3-2",
      "5-4-1": "5-4-1",
      ohne: `Ohne ${FORMATION}`,
    } satisfies Record<FLAufstellungFormation, string>,
    /** The club's last line-up, which the editor's formation select takes over as an act. */
    last: "Letzte Aufstellung",
    /** The last circle of a row too narrow for everyone, standing for the rest. */
    more: (count: number) => `+${formatNumber(count)}`,
    dueBy: (day: CalendarDay) => `Aufstellung bis ${formatDate(day)}`,
    /** Beside the „Überfällig“ chip, a whole phrase still: „seit“ with the noun alone would say the line-up stands. */
    overdueSince: (day: CalendarDay) => `Aufstellung seit ${formatDate(day)} überfällig`,
    overdue: "Überfällig",
    overdueOnCard: "Aufstellung überfällig",
    /** Once the team's seats can change nothing more before the match. */
    locked: "Gesperrt",
    lockedLine: "Änderungen trägt jetzt die Liga ein.",
  },

  template: {
    toContent: "Zum Inhalt",
    more: "Mehr",
    less: "Weniger",
    showAll: "Alle anzeigen",
    /** The menu's landmark name, which a screen reader says after the role, so it never repeats „Navigation“. */
    navigation: "Hauptmenü",
    /** The account's place, one word signed in and out alike. */
    account: "Konto",
    menu: "Menü",
    theme: { label: "Darstellung", dark: "Dunkel", light: "Hell", system: "System" },
    /** Named for what the next press does. */
    sidebar: { collapse: "Seitenleiste einklappen", expand: "Seitenleiste ausklappen" },

    contents: "Inhalt",
    guide: "Leitfaden",
    savePdf: "Als PDF speichern",

    liga: "Liga",
    legal: "Rechtliches",
    oberstufenliga: "Die Frankfurter Oberstufenliga",
    supportedBy: "Mit Unterstützung von",
    instagram: "Instagram",
    threads: "Threads",
    copyright: (year: number, brand: Copy) => `© ${String(year)} ${brand}`,

    changes: "Änderungen",
    changesPending: (count: number) => (count === 1 ? "1\u00A0Änderung" : boundBy(formatNumber(count), "Änderungen")),
    changesLost: (count: number) =>
      count === 1 ? "1\u00A0Änderung geht verloren." : `${boundBy(formatNumber(count), "Änderungen")} gehen verloren.`,
    /** While an editor's draft holds unsaved changes, which close every act of it. */
    draftUnsaved: "Gesperrt, solange Änderungen ungespeichert sind",
    /** Each reason once, in `LOCK`'s order: „Gesperrt seit Saisonbeginn und durch Spielplan.“ */
    lockLine: (reasons: readonly LockReason[]) =>
      `${lockOpening(reasons)} ${formatList((Object.keys(LOCK) as LockReason[]).filter((by) => reasons.includes(by)).map((by) => LOCK[by]))}.`,
    /** A save refused for its fields: the fields say what, the status line that one or more are off. */
    checkFields: "Nicht alles ist richtig ausgefüllt.",
    open: "Offen",

    /** A page a mail opened whose link no longer holds: one title for an expired, mistyped or tampered link alike. */
    linkInvalid: "Link nicht mehr gültig",
    /** The page opened without the link its mail holds, which still works. */
    linkMissing: "Öffne den Link in deiner E-\u2060Mail",
  },

  brand: {
    name: "Frankfurt League",
    shortName: "FL",
    description:
      "Die Frankfurt League ist die Fußballliga der Frankfurter Oberstufen. Abi-Jahrgänge spielen 11 gegen 11 um den Titel. Jedes Spiel bringt Geld für den Abiball.",
  },
});
