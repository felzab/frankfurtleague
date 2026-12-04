import "server-only";

import { ROLE_ROOTS, ROUTES } from "@/core/routes";
import { readOwnSaisons } from "@/features/roles/queries";
import { requireRole } from "@/features/roles/resolvers";

import type { PersonKind } from "@/features/roles/queries";

/** Each person place's Übersicht, a season's, whose address without the season is its root. */
const OVERVIEW = { spieler: "spielerOverview", schiedsrichter: "schiedsrichterOverview" } as const satisfies Record<
  PersonKind,
  keyof typeof ROLE_ROOTS
>;

/**
 * Whether `saison` is one the person's own records of `kind` stand in, which a season's page holds its address to; a
 * person holding no such Funktion is sent on before. The seasons are the frame's own read, so judging the address
 * costs no request.
 */
export async function isOwnSaison(kind: PersonKind, saison: string): Promise<boolean> {
  await requireRole(kind, ROUTES[OVERVIEW[kind]].path(saison));
  const saisons = await readOwnSaisons(kind);
  return saisons?.entries.some((entry) => entry.id === saison) === true;
}

/**
 * The season a place's address without a season draws its Übersicht in, the one the frame's season button stands on
 * by standard; `null` while the person's records stand in no season. A person holding no such Funktion is sent on
 * before. The seasons are the frame's own read, so they cost the page no request of its own.
 */
export async function standardSaison(kind: PersonKind): Promise<string | null> {
  await requireRole(kind, ROLE_ROOTS[OVERVIEW[kind]]);
  const saisons = await readOwnSaisons(kind);
  return saisons?.standard ?? null;
}
