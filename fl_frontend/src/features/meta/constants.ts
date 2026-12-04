import type { CalendarDay } from "@/core/format";
import type { Sponsor } from "@/kit/TileGrid";

// Content in code and not data: no database backing and no admin surface, so a change here is a deploy. The
// pages it feeds change once or twice a year.

/** What an organiser does, keyed into the catalogue's roles: a board member's office, else their field. */
export type OrganiserRole = "vorsitzender" | "vorsitzende" | "schatzmeister" | "stellvertreter" | "website" | "sportliches" | "organisation";

/** By first names alone, the board first, since the Impressum names the board in full from a list of its own. */
export const ORGANISERS: ReadonlyArray<{ name: string; role: OrganiserRole }> = [
  { name: "David", role: "vorsitzender" },
  { name: "Maria-Lucia", role: "vorsitzende" },
  { name: "Janosch", role: "schatzmeister" },
  { name: "Matteo", role: "stellvertreter" },
  { name: "Felix", role: "website" },
  { name: "Nick", role: "sportliches" },
  { name: "Jonathan", role: "sportliches" },
  { name: "Lovis", role: "organisation" },
  { name: "Nael", role: "organisation" },
];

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
export const DATENSCHUTZ_AS_OF: CalendarDay = "2026-11-29";
