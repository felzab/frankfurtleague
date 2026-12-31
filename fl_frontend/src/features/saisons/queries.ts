import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";

import { orMissing } from "@/core/errors";
import {
  saisonsGetFrame,
  saisonsGetKoRunde,
  saisonsGetSaisonAdmin,
  saisonsGetSaisonOverview,
  saisonsGetSaisonsAdmin,
  saisonsGetSpiel,
  saisonsGetSpielplan,
  saisonsGetStages,
  saisonsGetTabelle,
  saisonsGetTeam,
  saisonsGetTeams,
  saisonsGetTorschuetzen,
} from "@/core/generated/client/sdk";
import { logger } from "@/core/logging";
import { SITE_CACHE_TAG } from "@/core/siteCache";
import { saleOf } from "@/core/tickets/sale";
import { listShopEvents, ticketsConnected } from "@/core/tickets/shop";
import { runAdminRead } from "@/shared/utils/adminRead";

import type {
  FLKoRundeResponse,
  FLSaisonAdminResponse,
  FLSaisonFrameResponse,
  FLSaisonOverviewResponse,
  FLSaisonsAdminListResponse,
  FLSaisonStagesResponse,
  FLSaisonTeamsResponse,
  FLSpielPageResponse,
  FLSpielplanResponse,
  FLTabelleResponse,
  FLTeamPageResponse,
  FLTorschuetzenResponse,
} from "@/core/generated/client/types";
import type { TicketSale } from "@/core/tickets/sale";
import type { ShopEvent } from "@/core/tickets/shop";

/** Every season, newest first by id, a planned one included, since a club is entered into a season only while it is planned. */
export const getAdminSaisons = cache(async (): Promise<FLSaisonsAdminListResponse> => runAdminRead(() => saisonsGetSaisonsAdmin()));

/** `null` where no season holds the id. */
export const getAdminSaison = cache(async (saisonId: string): Promise<FLSaisonAdminResponse | null> =>
  runAdminRead(() => orMissing(saisonsGetSaisonAdmin(saisonId))),
);

/** The season's open work, `null` where no season holds the id. */
export const getSaisonOverview = cache(async (saisonId: string): Promise<FLSaisonOverviewResponse | null> =>
  runAdminRead(() => orMissing(saisonsGetSaisonOverview(saisonId))),
);

/** Every season, a planned one included, the newest first. */
export async function getSaisonFrame(): Promise<FLSaisonFrameResponse> {
  "use cache";

  cacheTag(SITE_CACHE_TAG);
  cacheLife("minutes");

  return saisonsGetFrame();
}

/** A season's stages, a planned one's among them; `null` where no season holds the id. */
export async function getStages(saisonId: string): Promise<FLSaisonStagesResponse | null> {
  "use cache";

  cacheTag(SITE_CACHE_TAG);
  cacheLife("minutes");

  return orMissing(saisonsGetStages(saisonId));
}

/** A season's scorers; `null` for an unknown season and for a planned one. */
export async function getTorschuetzen(saisonId: string): Promise<FLTorschuetzenResponse | null> {
  "use cache";

  cacheTag(SITE_CACHE_TAG);
  cacheLife("minutes");

  return orMissing(saisonsGetTorschuetzen(saisonId));
}

export async function getSpielplan(saisonId: string): Promise<FLSpielplanResponse | null> {
  "use cache";

  cacheTag(SITE_CACHE_TAG);
  cacheLife("minutes");

  return orMissing(saisonsGetSpielplan(saisonId));
}

/** A season's knockout matchdays, none before the draw; `null` for an unknown season and for a planned one. */
export async function getKoRunde(saisonId: string): Promise<FLKoRundeResponse | null> {
  "use cache";

  cacheTag(SITE_CACHE_TAG);
  cacheLife("minutes");

  return orMissing(saisonsGetKoRunde(saisonId));
}

/** Places as the backend numbers them. */
export async function getTabelle(saisonId: string): Promise<FLTabelleResponse | null> {
  "use cache";

  cacheTag(SITE_CACHE_TAG);
  cacheLife("minutes");

  return orMissing(saisonsGetTabelle(saisonId));
}

export async function getSaisonTeams(saisonId: string): Promise<FLSaisonTeamsResponse | null> {
  "use cache";

  cacheTag(SITE_CACHE_TAG);
  cacheLife("minutes");

  return orMissing(saisonsGetTeams(saisonId));
}

export async function getTeamPage(saisonId: string, teamId: string): Promise<FLTeamPageResponse | null> {
  "use cache";

  cacheTag(SITE_CACHE_TAG);
  cacheLife("minutes");

  return orMissing(saisonsGetTeam(saisonId, teamId));
}

export async function getSpielPage(saisonId: string, spielId: string): Promise<FLSpielPageResponse | null> {
  "use cache";

  cacheTag(SITE_CACHE_TAG);
  cacheLife("minutes");

  return orMissing(saisonsGetSpiel(saisonId, spielId));
}

/** Empty where the shop does not answer, kept as long as an answer, so that an outage holds up one page a minute and not each. */
async function getShopEvents(): Promise<readonly ShopEvent[]> {
  "use cache";

  cacheTag(SITE_CACHE_TAG);
  cacheLife("minutes");

  try {
    return await listShopEvents();
  } catch (failed) {
    logger.warn("tickets.sale_unread", { failed });
    return [];
  }
}

/** Where a match's online sale stands, `null` where its page says nothing of tickets. */
export async function getTicketSale(spielId: string): Promise<TicketSale | null> {
  return ticketsConnected() ? saleOf(await getShopEvents(), spielId) : null;
}
