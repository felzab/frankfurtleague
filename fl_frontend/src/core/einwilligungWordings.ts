import { ROUTES } from "./routes";

import type { Route } from "next";
import type {
  FLEinwilligungChoice,
  FLEinwilligungTextVersion,
  FLSchiedsrichterTextVersion,
  FLSeatTextVersion,
  FLSpielerTextVersion,
} from "./generated/client/types";

/** The line under a control: its words, a link among them where it points to a page. */
export type EinwilligungLine = ReadonlyArray<string | { readonly href: Route; readonly label: string }>;

/** Boxes of one kind: a question over them, or one box whose own label asks, each box ticking one stored choice. */
export type EinwilligungGroup = { readonly boxes: ReadonlyArray<{ readonly choice: FLEinwilligungChoice; readonly label: string }> } & (
  { readonly question: string } | { readonly line: EinwilligungLine }
);

/** What one kind of person is asked: the groups, and the line under them all. */
type EinwilligungWording = { readonly groups: readonly EinwilligungGroup[]; readonly line: EinwilligungLine };

/** A wording no page shows any more: a sentence, or a question and its answers by the value they stored. */
type FormerWording = { readonly line: EinwilligungLine } & (
  { readonly label: string } | { readonly question: string; readonly options: Readonly<Record<string, string>> }
);

const PRIVACY_NOTICE = ROUTES.privacyNotice.path();

const NAME_AND_MEDIA = [
  {
    question: "Die Liga darf auf ihrer Website veröffentlichen:",
    boxes: [
      { choice: "website_name", label: "Meinen Namen" },
      { choice: "website_media", label: "Fotos, Videos und Interviews von mir" },
    ],
  },
  {
    question: "Die Liga darf auf Instagram veröffentlichen:",
    boxes: [
      { choice: "instagram_name", label: "Meinen Namen" },
      { choice: "instagram_media", label: "Fotos, Videos und Interviews von mir" },
    ],
  },
] as const;

const WHATSAPP = {
  boxes: [{ choice: "whatsapp", label: "Die Liga darf mich auch über WhatsApp erreichen und in ihre WhatsApp-Gruppen aufnehmen." }],
  line: [
    "Dafür erhält WhatsApp deine Telefonnummer und unsere Nachrichten. In den Gruppen sehen die anderen Mitglieder deinen Namen und deine Telefonnummer.",
  ],
} as const;

const WITHDRAWABLE = [
  "Du kannst jede Einwilligung jederzeit in deinem Konto oder per E-Mail an kontakt@frankfurtleague.de widerrufen. Mehr unter ",
  { href: PRIVACY_NOTICE, label: "Datenschutz" },
  ".",
] as const;

/**
 * Every consent wording a stored record can name, under the label its evidence stamps, since a record proves what its
 * person was shown only while its words stand.
 */
export const EINWILLIGUNG_WORDINGS = {
  "2027-01-spieler-1": {
    groups: NAME_AND_MEDIA,
    line: [
      "Vom Nachnamen zeigen wir nur den Anfangsbuchstaben. Neben deinem Namen stehen auf der Website auch Trikotnummer, Position, Rolle, Aufstellungen, Tore und Karten, ohne ihn steht dort „anonym“. ",
      ...WITHDRAWABLE,
    ],
  },
  "2027-01-schiedsrichter-1": {
    groups: [WHATSAPP, ...NAME_AND_MEDIA],
    line: [
      "Vom Nachnamen zeigen wir nur den Anfangsbuchstaben. Auf der Website steht dein Name ab deiner Zusage beim Spiel, neben Datum, Uhrzeit und Spielort. Ohne ihn steht dort „anonym“. ",
      ...WITHDRAWABLE,
    ],
  },
  "2027-01-kontakt-1": {
    groups: [
      WHATSAPP,
      {
        question: "Die Liga darf Fotos, Videos und Interviews von mir veröffentlichen:",
        boxes: [
          { choice: "website_media", label: "Auf ihrer Website" },
          { choice: "instagram_media", label: "Auf Instagram" },
        ],
      },
    ],
    line: WITHDRAWABLE,
  },
  "2026-12-whatsapp-2": {
    label: "Die Liga darf mich auch über WhatsApp erreichen und in ihre WhatsApp-Gruppen aufnehmen.",
    line: [
      "Dafür erhält WhatsApp deine Telefonnummer und unsere Nachrichten; in den WhatsApp-Gruppen sehen die anderen Mitglieder deinen Namen und deine Telefonnummer. Du kannst das jederzeit in deinem Konto oder per E-Mail an kontakt@frankfurtleague.de widerrufen. Mehr unter ",
      { href: PRIVACY_NOTICE, label: "Datenschutz" },
      ".",
    ],
  },
  "2026-11-media-1": {
    label: "Die Liga darf Fotos, Videos und Interviews von mir auf ihrer Website und auf Instagram veröffentlichen.",
    line: [
      "Du kannst das jederzeit in deinem Konto oder per E-Mail an kontakt@frankfurtleague.de widerrufen. Mehr unter ",
      { href: PRIVACY_NOTICE, label: "Datenschutz" },
      ".",
    ],
  },
  "2026-12-name-2": {
    question: "Was darf von deinem Namen auf der Website und auf Instagram stehen?",
    options: {
      kader_public: "Vorname und Anfangsbuchstabe des Nachnamens",
      internal: "Kein Name",
    },
    line: [
      "Du kannst das jederzeit in deinem Konto oder per E-Mail an kontakt@frankfurtleague.de widerrufen. Mehr unter ",
      { href: PRIVACY_NOTICE, label: "Datenschutz" },
      ".",
    ],
  },
  "2026-11-name-kader-1": {
    question: "Was darf von deinem Namen auf der Website stehen?",
    options: {
      kader_public: "Vorname und Anfangsbuchstabe des Nachnamens",
      internal: "Kein Name",
    },
    line: [
      "Ohne Namen steht dort „anonym“. Du kannst das jederzeit in deinem Konto oder per E-Mail an kontakt@frankfurtleague.de ändern. Mehr unter ",
      { href: PRIVACY_NOTICE, label: "Datenschutz" },
      ".",
    ],
  },
  // A rewording takes a new label, dated the month it goes live, and the old one goes only once no stored record cites it.
} as const satisfies Readonly<Record<CurrentTextVersion, EinwilligungWording>> &
  Readonly<Record<Exclude<FLEinwilligungTextVersion, CurrentTextVersion>, FormerWording>>;

export type CurrentTextVersion = FLSpielerTextVersion | FLSchiedsrichterTextVersion | FLSeatTextVersion;

// Each kind's current label, the one the backend's request schema admits, so a press from a page drawn before a
// rewording is answered as a stale page, and a label moved there alone fails the type check here.
export const SPIELER_TEXT_VERSION = "2027-01-spieler-1" satisfies FLSpielerTextVersion;
export const SCHIEDSRICHTER_TEXT_VERSION = "2027-01-schiedsrichter-1" satisfies FLSchiedsrichterTextVersion;
export const SEAT_TEXT_VERSION = "2027-01-kontakt-1" satisfies FLSeatTextVersion;
