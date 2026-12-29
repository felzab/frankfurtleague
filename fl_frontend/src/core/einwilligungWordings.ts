import { ROUTES } from "./routes";

import type { Route } from "next";
import type {
  FLEinwilligungScope,
  FLEinwilligungTextVersion,
  FLSchiedsrichterTextVersions,
  FLSeatTextVersions,
  FLSpielerTextVersions,
} from "./generated/client/types";

/** The line under a control: its words, a link among them where it points to a page. */
export type EinwilligungLine = ReadonlyArray<string | { readonly href: Route; readonly label: string }>;

/** A consent given by one switch: the switch's own sentence, its whole label, and the line under it. */
export type SwitchWording = { readonly label: string; readonly line: EinwilligungLine };

/** A consent given by picking one of the scopes `scope` stores: the question, each option by the value it writes, and the line. */
export type ScopeWording = {
  readonly question: string;
  readonly options: Readonly<Record<FLEinwilligungScope, string>>;
  readonly line: EinwilligungLine;
};

const PRIVACY_NOTICE = ROUTES.privacyNotice.path();

/**
 * Every consent wording a stored record can name, spelled out whole under the label its evidence stamps, since a record
 * proves what its person was shown only while its words stand.
 */
export const EINWILLIGUNG_WORDINGS = {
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
  "2027-01-name-kader-2": {
    question: "Was darf von deinem Namen auf der Website und auf Instagram stehen?",
    options: {
      kader_public: "Vorname und Anfangsbuchstabe des Nachnamens",
      internal: "Kein Name",
    },
    line: [
      "Neben deinem Namen stehen auf der Website auch deine Trikotnummer, Position und Rolle, deine Aufstellungen, Tore und Karten. Suchmaschinen können diese Seiten finden. Du kannst das jederzeit in deinem Konto oder per E-Mail an kontakt@frankfurtleague.de widerrufen. Mehr unter ",
      { href: PRIVACY_NOTICE, label: "Datenschutz" },
      ".",
    ],
  },
  // No page shows it: a pupil's stored yes under it stays good for the website.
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
} as const satisfies Readonly<Record<FLEinwilligungTextVersion, SwitchWording | ScopeWording>>;

// Each choice's current label, the one the backend's request schema admits, so a press from a page drawn before a
// rewording is answered as a stale page, and a label moved there alone fails the type check here.
export const SEAT_TEXT_VERSIONS = { scope: "2026-12-whatsapp-2", media: "2026-11-media-1" } as const satisfies FLSeatTextVersions;
export const SPIELER_TEXT_VERSIONS = { scope: "2027-01-name-kader-2", media: "2026-11-media-1" } as const satisfies FLSpielerTextVersions;
export const SCHIEDSRICHTER_TEXT_VERSIONS = {
  scope: "2026-12-name-2",
  media: "2026-11-media-1",
} as const satisfies FLSchiedsrichterTextVersions;

/** The words a kind's page shows beside its two choices, read off its labels so a page shows what its press stamps. */
export const SEAT_WORDINGS = { scope: EINWILLIGUNG_WORDINGS[SEAT_TEXT_VERSIONS.scope], media: EINWILLIGUNG_WORDINGS[SEAT_TEXT_VERSIONS.media] };
export const SPIELER_WORDINGS = {
  scope: EINWILLIGUNG_WORDINGS[SPIELER_TEXT_VERSIONS.scope],
  media: EINWILLIGUNG_WORDINGS[SPIELER_TEXT_VERSIONS.media],
};
export const SCHIEDSRICHTER_WORDINGS = {
  scope: EINWILLIGUNG_WORDINGS[SCHIEDSRICHTER_TEXT_VERSIONS.scope],
  media: EINWILLIGUNG_WORDINGS[SCHIEDSRICHTER_TEXT_VERSIONS.media],
};
