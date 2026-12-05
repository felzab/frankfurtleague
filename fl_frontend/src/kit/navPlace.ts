import { ROUTES } from "@/core/routes";

/**
 * The entry the address belongs to: the longest one the path equals or lies under, so an area's Übersicht
 * is not marked on a page beneath it that has an entry of its own.
 */
export function currentOf<Href extends string>(path: string, hrefs: ReadonlyArray<Href>) {
  return hrefs
    .filter((href) => path === href || path.startsWith(`${href}/`))
    .reduce<Href | null>((best, href) => (best === null || href.length > best.length ? href : best), null);
}

/** The rows declaring the page their page belongs to. */
const PLACED = Object.values(ROUTES).filter((row) => "place" in row);

/** Whether the path is the row's page, its `[saison]` matching only the season the address names, never an absent one. */
function isPageOf(row: (typeof PLACED)[number], saison: string | undefined, path: string) {
  const pattern = row.place.pattern.split("/");
  const segments = path.split("/");
  return (
    pattern.length === segments.length &&
    pattern.every((segment, index) =>
      segment === "[saison]" ? segments[index] === saison : segment.startsWith("[") || segment === segments[index],
    )
  );
}

/**
 * The address of the page the path's route declares its page belongs to, taking the path's dynamic segments in the
 * pattern's order, or `undefined` where it declares none.
 */
export function declaredPlaceOf(path: string, saison: string | undefined): string | undefined {
  const row = PLACED.find((each) => isPageOf(each, saison, path));
  if (row === undefined) return undefined;
  const segments = path.split("/");
  const values = row.place.pattern.split("/").flatMap((segment, index) => (segment.startsWith("[") ? [segments[index] ?? ""] : []));
  return (ROUTES[row.place.entry].path as (...given: string[]) => string)(...values);
}

/**
 * The entry a page belongs to, its route's declared place before the entry its address lies under, read from the route
 * table rather than the page, since the frame drawing the menu stands above every page and their layouts.
 */
export function placeOf<Href extends string>(path: string, saison: string | undefined, hrefs: ReadonlyArray<Href>) {
  const declared = declaredPlaceOf(path, saison);
  const own = declared === undefined ? undefined : hrefs.find((href) => href === declared);
  return own ?? currentOf(path, hrefs);
}
