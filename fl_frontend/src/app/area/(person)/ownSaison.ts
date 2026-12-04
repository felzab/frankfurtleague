import "server-only";

import { ROLE_ROOTS, ROUTES } from "@/core/routes";
import { requireRole } from "@/features/roles/personGuards";
import { readOwnSaisons } from "@/features/roles/queries";

import type { PersonKind } from "@/features/roles/queries";

/** Each person place's Übersicht, a season's, whose address without the season is its root. */
const OVERVIEW = { spieler: "spielerOverview", schiedsrichter: "schiedsrichterOverview" } as const satisfies Record<
  PersonKind,
  keyof typeof ROLE_ROOTS
>;

/**
 * A person holding no such Funktion is sent on first, and the seasons are the frame's own read, so judging the address
 * costs no request.
 */
export async function isOwnSaison(kind: PersonKind, saison: string): Promise<boolean> {
  await requireRole(kind, ROUTES[OVERVIEW[kind]].path(saison));
  const saisons = await readOwnSaisons(kind);
  return saisons?.entries.some((entry) => entry.id === saison) === true;
}

/**
 * The season the frame's season button stands on by standard, `null` while the person's records stand in none; the
 * seasons are the frame's own read, so they cost no request.
 */
export async function standardSaison(kind: PersonKind): Promise<string | null> {
  await requireRole(kind, ROLE_ROOTS[OVERVIEW[kind]]);
  const saisons = await readOwnSaisons(kind);
  return saisons?.standard ?? null;
}
