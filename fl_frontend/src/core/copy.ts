import { formatList, formatNumber, formatOrdinal } from "./format";
import { FLKontaktSeat } from "./generated/client/types";

import type { Route } from "next";

declare const copyBrand: unique symbol;

const KONTAKT_SEAT_LONG_FORM = {
  ansprechperson: "Ansprechperson",
  stellvertretung: "Stellvertretung",
  trainer: "Trainerin oder Trainer",
} as const satisfies Record<FLKontaktSeat, string>;

/** The seats as a label names them, a box's title or a row's line, where the masculine alone stands. */
export const KONTAKT_SEAT_LABEL = { ...KONTAKT_SEAT_LONG_FORM, trainer: "Trainer" } as const satisfies Record<FLKontaktSeat, string>;

/**
 * The seats one reader holds as one phrase, in the order the backend publishes, so a person holding two seats reads one
 * phrase whichever record the seats came from; a label names them in `KONTAKT_SEAT_LABEL`.
 */
export function seatsText(seats: readonly FLKontaktSeat[], form: Record<FLKontaktSeat, string> = KONTAKT_SEAT_LONG_FORM): string {
  return formatList(
    Object.values(FLKontaktSeat)
      .filter((seat) => seats.includes(seat))
      .map((seat) => form[seat]),
  );
}

/**
 * A string the catalogue wrote, which every kit text prop takes, so a string typed into a page does not compile save
 * through `as Copy`.
 */
export type Copy = string & { readonly [copyBrand]: true };

/**
 * A record's own data where words stand, such as a club's name, marked as data so a string typed into a page has no way
 * into a text slot, the lint refusing a literal inside one.
 */
export type RecordText = { readonly record: string };

/** What a kit text slot shows: the catalogue's words, or a record's own data. */
export type Words = Copy | RecordText;

export const textOf = (words: Words): string => (typeof words === "string" ? words : words.record);

/** A link inside a sentence's runs, named by the catalogue, or by a record's own data where `Label` says so. */
export type TextLink<Label = Copy> = { readonly href: Route; readonly label: Label };

type Catalogue<T> = T extends string
  ? Copy
  : T extends (...args: infer A) => string
    ? (...args: A) => Copy
    : T extends (...args: infer A) => string | undefined
      ? (...args: A) => Copy | undefined
      : T extends (...args: infer A) => readonly unknown[]
        ? (...args: A) => Runs<ReturnType<T>>
        : { readonly [K in keyof T]: Catalogue<T[K]> };

/**
 * A sentence around a value, as an entry returns it in reading order: each of its own words a `Copy`, and the value as
 * its reader marks it, set semibold or as a link, left as it came.
 */
type Runs<R> = { readonly [K in keyof R]: R[K] extends string ? Copy : R[K] };

/**
 * The only assertion to `Copy`, branding the whole tree at once so no entry stays plain, never called outside the
 * catalogue files, where it would brand a typed string as the catalogue's.
 */
export const catalogue = <const T>(tree: T): Catalogue<T> => tree as Catalogue<T>;

// Each label is the verb's infinitive capitalised, so `withObject` lower-cases its first letter alone.
export const VERB = {
  create: "Anlegen",
  save: "Speichern",
  delete: "Löschen",
  remove: "Entfernen",
  withdraw: "Zurückziehen",
  deregister: "Austragen",
  send: "Senden",
  submit: "Abschicken",
  confirm: "Bestätigen",
  accept: "Annehmen",
  /** A team's own admission of a registered pupil, the glossary's `aufnehmen`, where `accept` is the league's of a school. */
  admit: "Aufnehmen",
  /** The league's release of a squad's waiting pupils for play, the participation agreement's „Freigabe“. */
  release: "Freigeben",
  /** A club's or a referee's agreement to a fixture's date, the glossary's `Zusage`, whose other answer is `decline`. */
  agree: "Zusagen",
  decline: "Ablehnen",
  oppose: "Widersprechen",
  adopt: "Übernehmen",
  discard: "Verwerfen",
  signIn: "Anmelden",
  signOut: "Abmelden",
  setUp: "Einrichten",
  rename: "Umbenennen",
  set: "Setzen",
  enter: "Eintragen",
  lineUp: "Aufstellen",
  edit: "Bearbeiten",
  swap: "Tauschen",
  replace: "Ersetzen",
  upload: "Hochladen",
  report: "Melden",
  handOver: "Übergeben",
  activate: "Aktivieren",
  retire: "Stilllegen",
  reactivate: "Reaktivieren",
  next: "Weiter",
  skip: "Überspringen",
  /**
   * An error card's one act, Next's `retry()`, which the edge's outage page types by hand as a link reloading the page,
   * so a rewording here is made there too.
   */
  retry: "Erneut versuchen",
} as const;

/** The closed set of button verbs: a button names its act with one of these. */
export type Verb = keyof typeof VERB;

// The words below compose entries in several audiences' catalogues, each a plain string no text slot takes, so a page
// reads the entry built of it.

// The glossary's spelling.
export const K_O_RUNDE = "K.-o.-Runde";
export const GRUPPE = (gruppe: string) => `Gruppe ${gruppe}`;

export const SIEG = "Sieg";
export const NIEDERLAGE = "Niederlage";
export const DATE_OPEN = "Termin offen";
export const SPIELER = "Spieler";
export const SCHIEDSRICHTER = "Schiedsrichter";
export const SCHIEDSRICHTERSCHEIN = "Schiedsrichterschein";
// The privacy notice's title, which the deletion's mail names as the place listing what outlives an erasure.
export const PRIVACY_NOTICE = "Datenschutz";

/**
 * Each reason an editor's fields can stand locked for, after „Gesperrt“ in the lock line's order, each as short as its
 * meaning allows, since the line never wraps and the longest pair fills most of a 360-px phone's line.
 */
export const LOCK = {
  /**
   * The season's start has passed, which fixes its scoring, its qualifiers and its clubs, and once a result is stored,
   * which no match takes before the start, the start date itself.
   */
  sinceStart: "seit Saisonbeginn",
  /** The season's start is still to come, before which no match takes a result. */
  untilStart: "bis Saisonbeginn",
  /** A Spielplan stands: the counts it was drawn from and a club's group move only with a new draw. */
  bySpielplan: "durch Spielplan",
  /** The club left the season, which fixes its group and its colour. */
  departed: "seit dem Austritt",
  /** The person confirmed their entry, which fixes the address their sign-in is keyed to: only an address change moves it. */
  confirmed: "seit der Bestätigung",
  /** The season has finished, which fixes a player's squad row: the number, position, level and role, and the row's place in the squad. */
  sinceEnd: "seit Saisonende",
} as const;

/** Why some of an editor's fields stand locked, which its lock line says once however many it holds. */
export type LockReason = keyof typeof LOCK;

/** A list's search label from its plural, for an entry whose plural the catalogue holds as a plain word. */
export const searchLabel = (plural: string) => `${plural} suchen`;
export const saisonName = (id: string) => `Saison ${id}`;
// The same name with a no-break space, for a phrase binding a word to it.
export const saisonNameBound = (id: string) => boundBy("Saison", id);
export const spieltagName = (position: number) => `${formatOrdinal(position)} Spieltag`;
// One match or several by their numbers, under the one noun: „Spiel 3“, „Spiel 3 und 4“.
export const spieleNamed = (nrs: readonly number[]) => `Spiel ${formatList(nrs.map(formatNumber))}`;
export const OWNER_TIER = "Leitung";
// The glossary's screen word for an address's access to the administration, a grant.
export const GRANT = "Zugang";
export const BEWERBUNGEN = "Bewerbungen";
export const REGISTRIERUNGEN = "Registrierungen";
export const KONTAKTPERSONEN = "Kontaktpersonen";
export const ADDRESS_CHANGES = "Adressänderungen";
export const EFFECTIVE_FROM = "Gilt ab";
export const VALID_UNTIL = "Gültig bis";
export const NOMINEE_FROM = "Nachnominierung ab";
export const NONE = "Keines";
export const AFTER = "Neu";
export const ACCOUNT_ERASED = "Konto gelöscht";

/**
 * A wait a sentence states, in the unit its bound is published in, each figure a literal, so a bound that moves fails
 * the type check here rather than printing a wrong plural.
 */
export type Wait = { readonly hours: 24 } | { readonly days: 7 };

/** A wait's two German forms, digits always: `span` after „gilt erst“, and `after` taking the dative. */
export const waitWords = (wait: Wait) =>
  "hours" in wait
    ? { span: boundBy(formatNumber(wait.hours), "Stunden"), after: `nach ${boundBy(formatNumber(wait.hours), "Stunden")}` }
    : { span: boundBy(formatNumber(wait.days), "Tage"), after: `nach ${boundBy(formatNumber(wait.days), "Tagen")}` };

/**
 * A number and its unit, „15 Tagen“, joined by a no-break space, which binds no preposition before them, so a line
 * breaks there as between any two words.
 */
export const boundBy = (...parts: string[]) => parts.join("\u00A0");

/** A sentence's runs as one string, for a page that writes its value in the sentence's own weight. */
export const runsText = (runs: readonly (string | { readonly strong: string })[]) =>
  runs.map((run) => (typeof run === "string" ? run : run.strong)).join("");

export const LINE_SEPARATOR = " \u00B7 ";

/** A row's one muted line: its parts in their order, a part the row lacks left out. */
export const lineOf = (parts: readonly (string | null)[]) => parts.filter((part) => part !== null).join(LINE_SEPARATOR);
