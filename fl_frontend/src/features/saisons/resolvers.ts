import { notFound } from "next/navigation";

import { getSaisonFrame } from "./queries";

import type { FLSaisonFrameResponse, FLSaisonStatus } from "@/core/generated/client/types";

/**
 * The season the admin frame opens on: the running one, else the list's first, `undefined` only for a league
 * holding none.
 */
export function selectSaison<T extends { id: string; status: FLSaisonStatus }>(saisons: readonly T[]): T | undefined {
  return saisons.find((saison) => saison.status === "active") ?? saisons[0];
}

/** The season a public address naming none leads to: the active one, else the next planned one, the frame's last. */
export function standardSaisonOf({ saisons, active_saison_id: active }: FLSaisonFrameResponse): string | null {
  return active ?? saisons.findLast((saison) => saison.status === "future")?.id ?? null;
}

/** Whether the public reads a season's clubs and matches, which a planned one withholds until its activation. */
export async function isPublicSaison(saisonId: string): Promise<boolean> {
  return (await getSaisonFrame()).saisons.some((saison) => saison.id === saisonId && saison.status !== "future");
}

/** Whether a season is over, so its lists hold all they will. */
export async function isPastPublicSaison(saisonId: string): Promise<boolean> {
  return (await getSaisonFrame()).saisons.some((saison) => saison.id === saisonId && saison.status === "past");
}

/**
 * A public season page's `[saison]` segment, a planned season's included, or `null` for an unknown or malformed one,
 * judged against the frame's one read so no such segment reaches the backend or keys a cache entry of its own.
 */
export async function publicSaisonOf(paramsPromise: Promise<{ saison: string }>): Promise<string | null> {
  const { saison } = await paramsPromise;
  return (await getSaisonFrame()).saisons.some(({ id }) => id === saison) ? saison : null;
}

/** A public season page's `[saison]` segment, or not-found, for the page's body. */
export async function resolvePublicSaisonParam(paramsPromise: Promise<{ saison: string }>): Promise<string> {
  const saison = await publicSaisonOf(paramsPromise);
  if (saison === null) notFound();

  return saison;
}
