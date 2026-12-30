import { VORSTAND } from "./brand";

import type { RecordText } from "./copy";
import type { CalendarDay } from "./format";

// Content in code and not data: no database backing and no admin surface, so a change here is a deploy. The
// pages it feeds change once or twice a year.

/** The field of an organiser off the board, keyed into the catalogue's roles. */
export type OrganiserRole = "website" | "sportliches" | "organisation";

/** By first names alone, the board first, each member under their office, so a change of the board is one edit. */
export const ORGANISERS: ReadonlyArray<{ name: string; amt: string } | { name: string; role: OrganiserRole }> = [
  ...VORSTAND.map(({ firstName, amt }) => ({ name: firstName, amt })),
  { name: "Felix", role: "website" },
  { name: "Nick", role: "sportliches" },
  { name: "Jonathan", role: "sportliches" },
  { name: "Lovis", role: "organisation" },
  { name: "Nael", role: "organisation" },
];

export type Sponsor = { name: RecordText; short?: RecordText; logo: string; href: string };

/**
 * The league's sponsors, each with its logo as the sponsor serves it, under `public/icons/sponsors/`, where the
 * icons' cache header covers it.
 */
const SPONSOR_ENTRIES: ReadonlyArray<{ name: string; short?: string; logo: string; href: string }> = [
  { name: "Stiftung Polytechnische Gesellschaft", short: "SPTG", logo: "/icons/sponsors/sptg.svg", href: "https://sptg.de" },
];

export const SPONSORS: readonly Sponsor[] = SPONSOR_ENTRIES.map(({ name, short, ...sponsor }) => ({
  ...sponsor,
  name: { record: name },
  ...(short === undefined ? {} : { short: { record: short } }),
}));

/**
 * The day the privacy notice's words took effect, set by hand, since a live `new Date()` is a dynamic read, which would
 * take the notice off the static shell.
 */
export const DATENSCHUTZ_AS_OF: CalendarDay = "2026-12-29";
/** The day the terms' words took effect, set by hand as the notice's is. */
export const TERMS_AS_OF: CalendarDay = "2026-12-30";
/** The day the Spielordnung's words took effect, the date its agreement's version carries, set by hand as the notice's is. */
export const SPIELORDNUNG_AS_OF: CalendarDay = "2026-12-20";
