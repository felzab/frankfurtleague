import { cache } from "react";

import { orMissing } from "@/core/errors";
import { spielerGetKader, spielerGetSelfSaison, spielerGetSpielerAdmin, spielerGetSpielerSaison } from "@/core/generated/client/sdk";
import { runAdminRead } from "@/shared/utils/adminRead";
import { runPersonRead } from "@/shared/utils/personRead";

import type {
  FLKaderResponse,
  FLSpielerAdminListResponse,
  FLSpielerSaisonAdminResponse,
  FLSpielerSaisonSelfResponse,
} from "@/core/generated/client/types";

/** The page has judged the season first. */
export async function getSpielerSaisonSelf(saisonId: string): Promise<FLSpielerSaisonSelfResponse> {
  return runPersonRead(() => spielerGetSelfSaison(saisonId));
}

/** Every team's; `null` where no season holds the id. */
export const getSpielerAdmin = cache(async (saisonId: string): Promise<FLSpielerAdminListResponse | null> =>
  runAdminRead(() => orMissing(spielerGetSpielerAdmin({ saison_id: saisonId }))),
);

/** `null` where the person holds no squad row of that season. */
export const getSpielerSaison = cache(async (spielerId: string, saisonId: string): Promise<FLSpielerSaisonAdminResponse | null> =>
  runAdminRead(() => orMissing(spielerGetSpielerSaison(spielerId, saisonId))),
);

/** Ausgetragen rows included, with the Stufen an edit may take. */
export const getKader = cache(async (teamId: string, saisonId: string): Promise<FLKaderResponse> =>
  runPersonRead(() => spielerGetKader(teamId, saisonId)),
);
