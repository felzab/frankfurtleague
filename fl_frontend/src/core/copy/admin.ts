import {
  ACCOUNT_ERASED,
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
  KONTAKT_SEAT_LONG_FORM,
  KONTAKTPERSONEN,
  lineOf,
  LOCK,
  NIEDERLAGE,
  NOMINEE_FROM,
  NONE,
  OWNER_TIER,
  REGISTRIERUNGEN,
  saisonNameBound,
  SCHIEDSRICHTER,
  SCHIEDSRICHTERSCHEIN,
  searchLabel,
  seatsText,
  SIEG,
  spieleNamed,
  SPIELER,
  textOf,
  VALID_UNTIL,
  waitWords,
} from "../copy";
import { formatEuro, formatInstantShort, formatList, formatNumber, formatPeriod } from "../format";
import { COPY } from "./shared";

import type { Copy, Wait, Words } from "../copy";
import type { CalendarDay } from "../format";
import type { Code, FLAction, FLAddressChangeWaitsOn, FLKontaktSeat, FLWithdrawalChoice } from "../generated/client/types";

const RETIREMENT = "Stilllegung";
const CONFIRMATIONS = "Bestätigungen";
const BANS = "Sperren";
const SINCE = "Seit";
const DELETED_BY_PASS = "Nach Frist gelöscht";
const ENTRY_OBJECTED = "Eintrag widersprochen";
const WITHDRAWAL_ENTERED = "Widerruf eingetragen";
const SEAT_CHANGED = "Sitz geändert";
const PHOTO_REMOVED = "Foto entfernt";
const LOGO_REMOVED = "Logo entfernt";
const NAMING = "Namensnennung";
const MEDIA = "Fotos und Videos";
const WHATSAPP = "WhatsApp";
// A state's day as a label, „Bestätigt am“, the day standing in the value beside it.
const labelOnDay = (state: Copy) => `${state} am`;
const LOG_ENTRIES = "Einträge";
const PERIOD = "Zeitraum";
const UNENTSCHIEDEN = "Unentschieden";
// The season settings' box that replaces a club, which an exit locked before the start names.
const REPLACEMENT = "Ersatz";
// The seats in a tooltip's five words, the Trainer's in the masculine a tight label allows.
const SEAT_SHORT_FORM = { ...KONTAKT_SEAT_LONG_FORM, trainer: "Trainer" } as const satisfies Record<FLKontaktSeat, string>;

/** The administration's own words, which no page outside it reads. */
export const ADMIN_COPY = catalogue({
  group: {
    saisonsAndSpiele: "Saisons und Spiele",
    schulenAndSpieler: "Schulen und Spieler",
    accessAndPrivacy: "Zugang und Datenschutz",
  },

  overview: {
    zusage: "Zusage",
    /** Which of the row's open parties agreed: one segment each. */
    zusageFrom: "Zusage von",
    /** A fixture's save that would delete a later match's result, a question only the match editor asks. */
    voidsLater: "Das löscht ein späteres Ergebnis.",
  },

  spielort: {
    /** The record as a danger box's sentence names it. */
    withArticle: "Der Spielort",
    search: COPY.shared.search(COPY.page.adminSpielorte),
    /** Under the rent once changed while matches to come are booked there: each keeps the rent it was booked at. */
    mietpreisReach: "Angesetzte Spiele behalten ihren Mietpreis",
  },

  /** A choice waiting for the season's start, in the lock line's own words. */
  untilStart: `Gesperrt ${LOCK.untilStart}`,
  /** A seat's or a link's chip where its last mail met trouble. */
  delivery: {
    delayed: "Noch nicht zugestellt",
    undeliverable: "Unzustellbar",
    suppressed: "Zustellung blockiert",
    complaint: "Als Spam gemeldet",
    held: "Nur abgelegt",
    /** The outbox gave the mail up after its tries, where „Nicht gesendet“ is a link no mail was ever owed. */
    abandoned: "Versand gescheitert",
  },

  facts: {
    fromNow: "Ab sofort",
    enteredOn: labelOnDay(COPY.shared.toast.done.enter),
  },
  /** The place of an address the log's erasure step replaced. */
  erasedActor: "Gelöschte Person",
  retirement: RETIREMENT,
  /** By the record with its article („Der Spielort“) and the records it is no longer picked for. */
  retireConsequence: (subject: Copy, what: Copy) => `${subject} steht für neue ${what} nicht mehr zur Auswahl.`,

  publicOnTeamPage: "Steht öffentlich auf der Teamseite",
  /** A new school's acceptance, which publishes the address it posts. */
  addressPublicOnZusage: "Die Adresse steht nach der Zusage öffentlich auf der Teamseite.",

  /** A choice waiting on two clubs while one is still open. */
  bothTeamsLocked: "Erst mit beiden Teams",
  /** Why a referee's or a venue's „Stilllegen“ is locked: a match still open names the record, its day gone by or not. */
  spieleToComeLocked: "Noch in offenen Spielen",
  /** A new school's replacement while its code is empty. */
  shorthandLocked: `Erst mit ${COPY.team.shorthand}`,

  kind: "Art",
  dates: {
    period: PERIOD,
    start: COPY.shared.start,
    end: "Ende",
    /** Under a matchday's dates: its fixtures' days bound them, which a match moved first frees. */
    startBound: "Spätestens am Tag des ersten Spiels",
    endBound: "Frühestens am Tag des letzten Spiels",
  },
  confirmations: CONFIRMATIONS,
  /** The day a link's last mail went. */
  sentOn: labelOnDay(COPY.shared.state.linkSent),
  /** Named by the act that closes it, since the season's chip still reads „Geplant“ between the switch and its start. */
  onlyPlanned: "Nur vor der Umstellung",
  departed: "Aus der Saison ausgeschieden",
  /** Why a squad row cannot return: a replacement took its club out of the season. */
  teamNotInSaison: "Team nicht in der Saison",
  /** A school the league holds no club of. */
  newSchool: "Neue Schule",

  schiedsrichter: {
    search: COPY.shared.search(COPY.page.adminSchiedsrichter),
    withArticle: "Die Person",
    kontaktData: "Kontaktdaten",
    confirmation: "Bestätigung",
    confirmedOn: (day: CalendarDay) => `${COPY.shared.state.confirmed} ${COPY.shared.onDay(day)}`,
    teamDescription: "Das Team, das die Person stellt",
    noTeam: NONE,
    schein: SCHIEDSRICHTERSCHEIN,
    scheinValidUntil: VALID_UNTIL,
    /** Why the day is typed rather than a picture uploaded: only the app's live view proves the licence. */
    scheinSeenLive: "Live in der DFBnet-App gesehen, kein Screenshot",
    /** The look's day and the administrator who looked, the value beside it. */
    scheinSeen: "Gesehen",
  },

  saison: {
    /**
     * The groups and the qualifiers per group multiply to no bracket the league plays, the two counts together being
     * at fault.
     */
    bracketImpossible: `Aus diesen Zahlen entsteht keine ${K_O_RUNDE}.`,

    scoring: "Wertung",
    gruppenAndKoRunde: `Gruppen und ${K_O_RUNDE}`,
    forfeit: "Wertung bei Nichtantreten",
    bewerbungsfenster: "Bewerbungsfenster",
    registrierungsfenster: "Registrierungsfenster",
    gruppentausch: "Gruppentausch",
    replacement: REPLACEMENT,
    invitations: "Registrierungslinks",
    /** Never „Spielplan“, which titles the box above it, nor the bare „Löschung“, a person's erasure. */
    dangerBox: (spielplan: boolean, activation: boolean) =>
      spielplan && activation ? "Spielplanlöschung und Umstellung" : spielplan ? "Spielplanlöschung" : "Umstellung",

    winPoints: SIEG,
    drawPoints: UNENTSCHIEDEN,
    /** On, a level group match goes to a shoot-out, whose winner and loser each score their own box. */
    ohneUnentschieden: `Ohne ${UNENTSCHIEDEN}`,
    lossPoints: NIEDERLAGE,
    tiebreak: COPY.shared.tiebreak,
    tordifferenz: COPY.shared.tordifferenz,
    direkterVergleich: COPY.shared.direkterVergleich,
    gruppen: "Gruppen",
    teamsPerGruppe: "Teams pro Gruppe",
    qualifiers: "Qualifikanten pro Gruppe",
    forfeitWinner: "Tore des Siegers",
    forfeitLoser: "Tore des Verlierers",
    maxKader: "Maximale Kadergröße",
    stufen: "Stufen",
    /** The registration link paused: the window stands, and a link opens nothing until the box is cleared. */
    registrierungPaused: "Registrierung pausiert",
    /** A season storing no registration window: a link opens nothing until the season's editor stores one. */
    noRegistrierungWindow: "Kein Registrierungsfenster",
    /** Why a link's send is locked before the switch, until which every link opens on a closed registration. */
    sendUntilActive: "Erst mit aktiver Saison",
    /** The application form paused: the window stands, and the form reads closed until the box is cleared. */
    bewerbungPaused: "Bewerbung pausiert",

    deleteConsequence: "Alle Spieltage und Spiele werden gelöscht.",

    outgoing: "Ausscheidendes Team",
    incoming: "Nachrückendes Team",
    replaceConsequence: (incoming: Words, outgoing: Words, gruppe: string) =>
      `Die ${SPIELER} von ${textOf(outgoing)} werden ausgetragen, ${textOf(incoming)} übernimmt ${GRUPPE(gruppe)} und alle Spiele.`,

    /** A team's registration link as its row states it. */
    linkSentOn: (day: CalendarDay) => `${COPY.shared.state.linkSent} ${COPY.shared.onDay(day)}`,
    noLinkYet: "Noch kein Link",
    noConfirmedAddress: "Keine bestätigte Adresse",
    /** Neither signatory seat is confirmed, so nobody agrees to a match or admits a pupil for the club. */
    noConfirmedSignatory: "Keine bestätigte Ansprechperson",
    addressBarred: "Adresse auf der Sperrliste",
    /** The rows say the rest. */
    sentTo: (count: number) => (count === 1 ? "An 1\u00A0Team gesendet" : `An ${boundBy(formatNumber(count), "Teams")} gesendet`),
    /** Why the send is locked: every team is passed over or already mailed, which its row says. */
    dispatchLocked: "Kein Link zu senden",
    dispatchConsequence: (count: number) =>
      count === 1 ? "1\u00A0Team bekommt seinen Link per E-Mail." : `${boundBy(formatNumber(count), "Teams")} bekommen ihren Link per E-Mail.`,

    /** A swap's facts row, one per club, its value the club moving into that group. */
    swapInto: (gruppe: string) => `${AFTER} in ${GRUPPE(gruppe)}`,
    /** The registration end's warn-hue consequence while it is today or past, by the day after the end. */
    registrierungEndsToday: COPY.shared.nomineeFrom,

    onto: (saison: string) => `Auf ${saisonNameBound(saison)}`,
    /** By the season the switch closes for good, after which a pupil whose last squad is older falls due for erasure. */
    activateConsequence: (left: string) => `Die ${saisonNameBound(left)} ist dann abgeschlossen, und wer zuletzt davor spielte, wird gelöscht.`,

    /** Why a season's act is locked, as its tooltip says it, by the refusal its write would answer, which the read serves. */
    locks: {
      activate_target_undrawn: "Erst mit Spielplan",
      activate_spieltage_undated: "Noch Spieltage ohne Datum",
      activate_saison_unfinished: "Erst mit allen Ergebnissen",
      spielplan_berichte_submitted: "Spielberichte liegen vor",
      // A group too full or one the season does not run is refused before it is stored, so a short group is the one case.
      spielplan_gruppen_off_rules: "Erst mit vollen Gruppen",
      spielplan_undraw_outside_its_window: (planned: boolean) => (planned ? "Spiele sind schon bearbeitet" : "Schon auf der Website gezeigt"),
      create_saison_future_stands: "Eine Saison ist schon geplant",
    } satisfies Partial<Record<Code, string | ((planned: boolean) => string)>>,
    /** A season's act locked by a refusal `locks` holds no phrase for, which only a page older than the API meets. */
    lockedOtherwise: "Zurzeit gesperrt",
  },

  spiel: {
    /** The match's `spiel_nr`, by which a bracket side and a refusal name it. */
    spielNr: "Spielnummer",
    ansetzung: "Ansetzung",
    /** The choice declaring a match lost for a side, by that side's name. */
    spielverlust: (team: Words) => `Spielverlust ${textOf(team)}`,
    /** Where the write moved other matches too, by their numbers. */
    alsoChanged: (spiele: readonly number[]) => `Auch ${spieleNamed(spiele)} geändert`,

    begegnung: "Begegnung",
    span: (start: CalendarDay | null, end: CalendarDay | null) => (start === null || end === null ? DATE_OPEN : formatPeriod(start, end)),
    /** Under a match's date: the matchday's span, the bound its save refuses a day outside of. */
    inSpieltag: (start: CalendarDay, end: CalendarDay) => `${COPY.spielplan.fact.spieltag} ${formatPeriod(start, end)}`,

    /** A club picked by hand over the side's source, which the side no longer follows once saved. */
    replacesQuelle: (quelle: Copy) => `Ersetzt ${quelle}`,
    onSpieltag: "Spielt schon an diesem Spieltag",
    /** An event after which the match carries no result, chosen over a stored one. */
    ergebnisDropped: (score: Copy) => `Ergebnis ${score} wird verworfen`,
    /** Under a score typed against the match's report, which the save then sets aside whole. */
    spielberichtDropped: "Spielbericht wird verworfen",
    fromSpielbericht: (result: Words) => `Laut Spielbericht ${textOf(result)}`,
    event: "Ereignis",
    /** An answer's line in a day's place, where an administrator entered it for its party. */
    enteredByLeague: "Von der Verwaltung eingetragen",
    /** A save voiding later matches' results, which it asks before, its rows naming each match and the result it loses. */
    voids: (count: number) => (count === 1 ? "Ein späteres Ergebnis wird gelöscht." : "Spätere Ergebnisse werden gelöscht."),
    photosMax: (max: number) => `Ein Spiel hat höchstens ${boundBy(formatNumber(max), "Fotos")}.`,
    withoutEinwilligung: "Ohne Einwilligung",
    /** Why a referee is not choosable: their own club plays the match. */
    ownTeamPlays: "Eigenes Team spielt",
    /** A club's share of rent and fee past the contract's cap, which the fixed Kostenbeitrag is no part of. */
    kostenanteilOverCap: (share: number, cap: number) =>
      `Kostenanteil je Team ${formatEuro(share)}, über ${formatEuro(cap)} nur mit Zustimmung in Textform`,
  },

  bewerbung: {
    search: COPY.shared.search(COPY.page.adminBewerbungen),
    incomplete: "Unvollständig",
    complete: "Vollständig",
    /** An undecided application's `Dublette`. */
    teamDouble: "Team doppelt",
    origin: "Herkunft",
    existingTeam: "Bestehendes Team",
    /** By the colour's `trikotFarbeName`. */
    wish: (farbe: string) => `Wunsch: ${farbe}`,
    cardOf: (position: number, total: number) => `Bewerbung ${formatNumber(position)} von ${formatNumber(total)}`,
    count: (count: number) => (count === 1 ? "1\u00A0Bewerbung" : boundBy(formatNumber(count), "Bewerbungen")),
    acceptManyConsequence: (saison: string) => `Die Teams werden endgültig Teil der ${saisonNameBound(saison)}.`,
    shorthandTaken: "Kürzel vergeben",
    acceptedCount: (count: number) =>
      count === 1 ? "1\u00A0Bewerbung angenommen" : `${boundBy(formatNumber(count), "Bewerbungen")} angenommen`,
    acceptedOn: labelOnDay(COPY.shared.toast.done.accept),
    declinedOn: labelOnDay(COPY.shared.state.declined),
    /** An undecided application's last day, after which the deletion pass takes it unless every seat confirmed. */
    validUntil: VALID_UNTIL,
    /** Why „Annehmen“ is locked while seats are unconfirmed, naming them in the seats' order: „Unbestätigt: Trainer“. */
    unconfirmedSeats: (seats: readonly FLKontaktSeat[]) => `${COPY.shared.state.unconfirmed}: ${seatsText(seats, SEAT_SHORT_FORM)}`,
    /** Why „Annehmen“ is locked while every group of the season is full. */
    allGruppenFull: "Alle Gruppen voll",
    toBewerbungen: "Zu den Bewerbungen",
    toTeams: "Zu den Teams",
  },

  team: {
    search: COPY.shared.search(COPY.page.teams),
    withArticle: "Das Team",
    ofSaison: "Alle Teams der Saison",
    gruppeFull: "Voll",
    /** The entry box's phrase for a club an open application of the season already names, by the club or by its school. */
    bewerbungOpen: "Bewerbung offen",
    /** A club of the league with no row in the season shown. */
    outside: "Nicht eingetragen",
    allEntered: "Alle Teams eingetragen",
    inSaison: (saison: string) => `In der ${saisonNameBound(saison)}`,
    /** Under Name and Kürzel once changed: a finished season keeps the name it was played under. */
    renameReach: "Gilt für laufende und geplante Saisons",
    /** Under a confirmed seat's name or address once changed, on an application its number too: the person confirms anew. */
    seatUnconfirmed: "Der Sitz gilt dann wieder als unbestätigt",
    description: "Beschreibung",
    austrittFrom: "Wirksam ab",
    registrierungLink: "Registrierungslink",
    /** The link box's day from which an entry through the link is a Nachnominierung, the link opening on until the season ends. */
    nomineeFrom: NOMINEE_FROM,
    linkOnce: "Der Link ist nur jetzt zu sehen.",
    linkVoidConsequence: COPY.team.linkVoidConsequence,
    dangerBox: (austritt: boolean, retirement: boolean) =>
      austritt && retirement ? `Austritt und ${RETIREMENT}` : austritt ? "Austritt" : RETIREMENT,
    austrittAct: "Austritt eintragen",
    /** Its open matches too, since nothing scores them by itself and an unscored one leaves its opponent short of points. */
    austrittConsequence: "Das Team scheidet endgültig aus der Saison aus. Offene Gruppenspiele wertest du danach einzeln.",
    /** Why an exit is locked before the draw, naming the settings' box that replaces the club instead. */
    austrittUntilSpielplan: `Vor dem Spielplan nur ${REPLACEMENT}`,
    austritt: "Austritt",
    austrittCorrectionTells: "Darüber geht keine E-Mail hinaus.",
    /** The write calls no fixture off, so the line says only what it ends. */
    austrittLine: "Offene Anfragen zu Spielen ab diesem Tag enden, Aufstellungen trägt die Liga ein.",
    retireLocked: "Spielt noch in einer Saison",
  },

  /** A person's consent answers as facts, the name's in the words of the option chosen and the others' as yes or no. */
  einwilligung: {
    naming: NAMING,
    whatsapp: WHATSAPP,
    media: MEDIA,
    yes: "Ja",
    no: "Nein",
  },

  spieler: {
    person: "Person",
    deregisteredOn: labelOnDay(COPY.shared.toast.done.deregister),
    einwilligung: "Einwilligung",
    confirmedOn: labelOnDay(COPY.shared.state.confirmed),
    kaderEntry: "Kadereintrag",
  },

  administrators: {
    object: "Administrator",
    tier: GRANT,
    pending: "Angekündigt",
    since: SINCE,
    pendingKind: { addition: "Neuer Administrator", handover: `Übergabe der ${OWNER_TIER}` },
    pendingLine: (kind: Copy, address: string | null, moment: string) =>
      lineOf([kind, address, `${EFFECTIVE_FROM} ${formatInstantShort(moment)}`]),
    additionConsequence: (wait: Wait) => `Der Zugang gilt ${waitWords(wait).after}.`,
    removeConsequence: "Der Zugang endet sofort.",
    handoverConsequence: (wait: Wait) => `Die ${OWNER_TIER} geht ${waitWords(wait).after} über, und du bleibst in der Verwaltung.`,
    handoverRunning: "Übergabe läuft schon",
    noAdministrator: "Noch kein Administrator",
    ownerOnly: `Nur für die ${OWNER_TIER}`,
    /** A withdrawal's sentence, by what waited. */
    withdrawConsequence: {
      addition: "Die Adresse bekommt keinen Zugang.",
      handover: `Die ${OWNER_TIER} bleibt bei dir.`,
    },
  },

  banList: {
    plural: BANS,
    search: searchLabel(BANS),
    /** „danach“: after the ban's own notice, which goes only where an account stands. */
    consequence: "Die Adresse kann sich nicht mehr anmelden und bekommt danach keine E-Mails.",
    /** Under the reason, which the ban's notice gives the barred person word for word. */
    reasonDescription: "Ohne Namen, denn die gesperrte Person liest den Text.",
    seatOf: (teams: readonly Words[]) => `Kontaktperson von ${formatList(teams.map(textOf))}`,
    duration: "Dauer",
    until: VALID_UNTIL,
    durationSaisons: (count: number) => (count === 1 ? "1\u00A0Saison" : boundBy(formatNumber(count), "Saisons")),
    liftConsequence: "Die Adresse kann sich wieder anmelden.",
  },

  report: {
    object: "Meldung",
    /** How many photos of one person the administration removed, as far back as the Protokoll reaches. */
    removedCount: "Entfernte Fotos",
  },

  erasure: {
    /** The reason's box, a free text no check reads. */
    reference: "Referenz der Anfrage",
    object: "Daten",
    consequence: "Alles unter dieser Adresse wird endgültig gelöscht.",
    /** The rows a confirmation counts beyond the entries `shared` and `page` name. */
    count: {
      teamSeats: "Sitze in Teams",
      bewerbungSeats: "Sitze in Bewerbungen",
    },
  },

  withdrawal: {
    object: "Widerruf",
    choice: { name: NAMING, whatsapp: WHATSAPP, media: MEDIA } satisfies Record<FLWithdrawalChoice, string>,
    ended: (kinds: readonly Copy[]) => formatList(kinds),
    /** What no press of the administration undoes: no administrative write grants a consent. */
    consequence: "Nur die Person kann wieder einwilligen.",
  },

  addressChange: {
    waitsOn: { previous_address: "Bisherige offen", new_address: "Neue offen", waiting_period: "Wartezeit" } satisfies Record<
      FLAddressChangeWaitsOn,
      string
    >,
    until: (moment: string) => `bis ${formatInstantShort(moment)}`,
    from: (moment: string) => `ab ${formatInstantShort(moment)}`,
    /** The typed address matching a listed row. */
    replaces: "Eine laufende Änderung wird ersetzt.",
  },

  actionLog: {
    /** The log's rows, apart from Konto's entries of the same word. */
    plural: LOG_ENTRIES,
    search: searchLabel(LOG_ENTRIES),
    what: "Was",
    who: "Wer",
    when: "Wann",
    /** „Wer“'s option and value for a scheduled pass. */
    automatic: "Automatisch",
    time: {
      days: (count: number) => `Letzte ${boundBy(formatNumber(count), "Tage")}`,
    },
    actor: { kontaktperson: (team: Words) => lineOf(["Kontaktperson", textOf(team)]), kontaktpersonNoTeam: "Kontaktperson" },
    /** A pass's label: one form, so a count of 1 needs no singular. */
    passCount: (noun: Copy, count: number) => `${noun}: ${formatNumber(count)}`,
    /** The same for a pass that takes one record at a time, the record named in the count's place. */
    passRecord: (noun: Copy, record: Words) => `${noun}: ${textOf(record)}`,
    /** An admission's label: the address's other pending registrations it deleted, in `passCount`'s one form. */
    admittedOthers: (count: number) => `Weitere Registrierungen gelöscht: ${formatNumber(count)}`,
    passNoun: {
      "retention.bewerbungen": BEWERBUNGEN,
      "retention.kontakte": KONTAKTPERSONEN,
      "retention.spielbestaetigungen": CONFIRMATIONS,
      "retention.spielberichte": "Spielberichte",
      "retention.spiel_photos": COPY.shared.photos,
      "retention.registrierungen": REGISTRIERUNGEN,
      "retention.schiedsrichter": SCHIEDSRICHTER,
      "retention.spieler": SPIELER,
      "retention.address_changes": ADDRESS_CHANGES,
      "retention.bans": BANS,
    } satisfies Record<Extract<FLAction, `retention.${string}`>, string>,
    action: {
      "saison.created": "Saison angelegt",
      "saison.changed": "Saison geändert",
      "saison.activated": "Saison umgestellt",
      "saison.gruppen_swapped": "Gruppen getauscht",
      "saison.spielplan_created": "Spielplan angelegt",
      "saison.spielplan_deleted": "Spielplan gelöscht",
      "saison.invitations_dispatched": "Registrierungslinks gesendet",
      "spieltag.changed": "Spieltag geändert",
      "spiel.changed": "Spiel geändert",
      "spiel.ergebnis_changed": "Ergebnis geändert",
      "spiel.photo_added": "Foto hochgeladen",
      "spiel.photo_removed": PHOTO_REMOVED,
      "spielbestaetigung.entered": "Zusage eingetragen",
      "spielbestaetigung.vorschlag_discarded": "Vorschlag verworfen",
      "spielbestaetigung.vorschlag_adopted": "Vorschlag übernommen",
      "spielbestaetigung.answered": "Termin beantwortet",
      "spielbericht.saved": "Spielbericht eingetragen",
      "aufstellung.saved": "Aufstellung eingetragen",
      "team.created": "Team angelegt",
      "team.entered": "Team eingetragen",
      "team.changed": "Team geändert",
      "team.logo_changed": "Logo geändert",
      "team.logo_removed": LOGO_REMOVED,
      "team.retired": "Team stillgelegt",
      "team.reactivated": "Team reaktiviert",
      "team.austritt_entered": "Austritt eingetragen",
      "team.austritt_corrected": "Austritt korrigiert",
      "team.seat_changed": SEAT_CHANGED,
      "team.seat_objected": ENTRY_OBJECTED,
      "team.seat_einwilligung_withdrawn": WITHDRAWAL_ENTERED,
      "team.replaced": "Team ersetzt",
      "team.invitation_created": "Registrierungslink angelegt",
      "team.invitation_withdrawn": "Registrierungslink zurückgezogen",
      "team.kader_released": "Kader freigegeben",
      "bewerbung.accepted": "Bewerbung angenommen",
      "bewerbung.declined": "Bewerbung abgelehnt",
      "bewerbung.seat_changed": SEAT_CHANGED,
      "bewerbung.seat_objected": ENTRY_OBJECTED,
      "bewerbung.seat_einwilligung_withdrawn": WITHDRAWAL_ENTERED,
      "spieler.changed": "Spieler geändert",
      "spieler.photo_removed": PHOTO_REMOVED,
      "spieler.deregistered": "Spieler ausgetragen",
      "spieler.reactivated": "Spieler reaktiviert",
      "spieler.released": "Spieler freigegeben",
      "spieler.einwilligung_withdrawn": WITHDRAWAL_ENTERED,
      "registrierung.admitted": "Spieler aufgenommen",
      "registrierung.declined": "Registrierung abgelehnt",
      "registrierung.einwilligung_withdrawn": WITHDRAWAL_ENTERED,
      "schiedsrichter.created": "Schiedsrichter angelegt",
      "schiedsrichter.changed": "Schiedsrichter geändert",
      "schiedsrichter.retired": "Schiedsrichter stillgelegt",
      "schiedsrichter.reactivated": "Schiedsrichter reaktiviert",
      "schiedsrichter.objected": ENTRY_OBJECTED,
      "schiedsrichter.einwilligung_withdrawn": WITHDRAWAL_ENTERED,
      "spielort.created": "Spielort angelegt",
      "spielort.changed": "Spielort geändert",
      "spielort.retired": "Spielort stillgelegt",
      "spielort.reactivated": "Spielort reaktiviert",
      "grant.added": "Administrator eingetragen",
      "grant.removed": "Administrator entfernt",
      "grant.addition_withdrawn": "Eintragung zurückgezogen",
      "grant.handover_started": "Übergabe gestartet",
      "grant.handover_withdrawn": "Übergabe zurückgezogen",
      "grant.handover_completed": "Übergabe abgeschlossen",
      // A holder's change once confirmed, as its wait begins: an administrator's start of one is `address_change.started`.
      "grant.address_change_started": "Adressänderung bestätigt",
      "grant.address_switched": "Adresse gewechselt",
      "ban.added": "Sperre eingetragen",
      "ban.removed": "Sperre entfernt",
      "report.photo_removed": PHOTO_REMOVED,
      "report.logo_removed": LOGO_REMOVED,
      "report.declined": "Meldung abgelehnt",
      "address_change.started": "Adressänderung gestartet",
      "address_change.discarded": "Adressänderung verworfen",
      "address_change.stopped": "Adressänderung gestoppt",
      "erasure.on_request": "Löschung auf Anfrage",
      "erasure.own": ACCOUNT_ERASED,
      "retention.bewerbungen": DELETED_BY_PASS,
      "retention.kontakte": DELETED_BY_PASS,
      "retention.spielbestaetigungen": DELETED_BY_PASS,
      "retention.spielberichte": DELETED_BY_PASS,
      "retention.spiel_photos": DELETED_BY_PASS,
      "retention.registrierungen": DELETED_BY_PASS,
      "retention.schiedsrichter": DELETED_BY_PASS,
      "retention.spieler": DELETED_BY_PASS,
      "retention.address_changes": DELETED_BY_PASS,
      "retention.bans": DELETED_BY_PASS,
    } satisfies Record<FLAction, string>,
  },
});
