import { notFound } from "next/navigation";

import { getSaisonFrame, getStages } from "./queries";

import type { FLSaisonStatus } from "@/core/generated/client/types";

/**
 * The season the admin frame opens on: the running one, else the list's first, `undefined` only for a league
 * holding none.
 */
export function selectSaison<T extends { id: string; status: FLSaisonStatus }>(saisons: readonly T[]): T | undefined {
  return saisons.find((saison) => saison.status === "active") ?? saisons[0];
}

/** Whether the public reads a season's clubs and matches, which a planned one withholds until its activation. */
export async function isPublicSaison(saisonId: string): Promise<boolean> {
  return (await getSaisonFrame()).saisons.some((saison) => saison.id === saisonId && saison.status !== "future");
}

/** Whether a season is over, so its lists hold all they will. */
export async function isPastPublicSaison(saisonId: string): Promise<boolean> {
  return (await getSaisonFrame()).saisons.some((saison) => saison.id === saisonId && saison.status === "past");
}

/** Whether a season's people are deleted, all but whoever holds a later one, so its empty list says nothing of whom it once held. */
export async function arePeopleDeleted(saisonId: string): Promise<boolean> {
  // An id is its season's year in four digits, so ids compare as text.
  return saisonId < (await getSaisonFrame()).oldest_kept_saison_id;
}

/** Whether a season's record is complete, from its decided final on: its row stays the current one until the next is activated. */
export async function isDecidedSaison(saisonId: string): Promise<boolean> {
  return ((await getStages(saisonId))?.podium ?? null) !== null;
}

/**
 * A public season page's `[saison]` segment, a planned season's included, or `null` for an unknown or malformed one,
 * judged against the frame's one read so no such segment reaches the backend or keys a cache entry of its own.
 */
export async function listedSaisonOf(paramsPromise: Promise<{ saison: string }>): Promise<string | null> {
  const { saison } = await paramsPromise;
  return (await getSaisonFrame()).saisons.some(({ id }) => id === saison) ? saison : null;
}

/** A public season page's `[saison]` segment, or not-found, for the page's body. */
export async function resolveListedSaisonParam(paramsPromise: Promise<{ saison: string }>): Promise<string> {
  const saison = await listedSaisonOf(paramsPromise);
  if (saison === null) notFound();

  return saison;
}
