import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";

import { ROUTES } from "@/core/routes";
import { getSaisonFrame } from "@/features/saisons/queries";
import { standardSaisonOf } from "@/features/saisons/resolvers";

import type { SAISONLESS_PAGES } from "@/core/routes";

/**
 * A route handler's redirect, sent before anything renders, so that a visitor and a prefetching link alike learn the
 * page they land on from the answer's status line.
 */
export function saisonlessRedirect(page: (typeof SAISONLESS_PAGES)[number]["page"]) {
  return async function GET(): Promise<never> {
    // The season is read per request, never at the build, which reaches no backend.
    await connection();
    const saison = standardSaisonOf(await getSaisonFrame());
    redirect(saison === null ? ROUTES.home.path() : ROUTES[page].path(saison));
  };
}
