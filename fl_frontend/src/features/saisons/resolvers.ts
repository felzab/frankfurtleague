import { notFound } from "next/navigation";

import { getSaisonFrame } from "./queries";

import type { FLSaisonStatus } from "@/core/generated/client/types";

/**
 * The season the admin frame opens on: the running one, else the list's first, `undefined` only for a league
 * holding none.
 */
export function selectSaison<T extends { id: string; status: FLSaisonStatus }>(saisons: readonly T[]): T | undefined {
  return saisons.find((saison) => saison.status === "active") ?? saisons[0];
}

/** Judged against the season pages' frame: a planned season the public may not read. */
export async function isPublicSaison(saisonId: string): Promise<boolean> {
  return (await getSaisonFrame()).saisons.some((saison) => saison.id === saisonId);
}

/**
 * Whether a season the public reads is over, so its lists hold all they will: the frame withholds the planned ones,
 * so every public season but the one the site is on is past.
 */
export async function isPastPublicSaison(saisonId: string): Promise<boolean> {
  return (await getSaisonFrame()).active_saison_id !== saisonId;
}

/**
 * A public season page's `[saison]` segment, or `null` for an unknown, malformed or withheld one, judged against the
 * frame's one read so no such segment reaches the backend or keys a cache entry of its own.
 */
export async function publicSaisonOf(paramsPromise: Promise<{ saison: string }>): Promise<string | null> {
  const { saison } = await paramsPromise;
  return (await isPublicSaison(saison)) ? saison : null;
}

/** A public season page's `[saison]` segment, or not-found, for the page's body. */
export async function resolvePublicSaisonParam(paramsPromise: Promise<{ saison: string }>): Promise<string> {
  const saison = await publicSaisonOf(paramsPromise);
  if (saison === null) notFound();

  return saison;
}
