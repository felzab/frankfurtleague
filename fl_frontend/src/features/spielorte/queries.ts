import { cache } from "react";

import { orMissing } from "@/core/errors";
import { spielorteGetSpielort, spielorteGetSpielorte } from "@/core/generated/client/sdk";
import { runAdminRead } from "@/shared/utils/adminRead";

import type { FLSpielort, FLSpielorteListResponse } from "@/core/generated/client/types";

/** Every venue, the retired ones included, on the admin tier, since the rent is money and the address serves no public page. */
export async function getSpielorte(): Promise<FLSpielorteListResponse> {
  return runAdminRead(() => spielorteGetSpielorte());
}

/** Retired or not; `null` where no venue holds the id, which the editor answers with its not-found page. */
export const getSpielort = cache(async (spielortId: string): Promise<FLSpielort | null> =>
  runAdminRead(() => orMissing(spielorteGetSpielort(spielortId).then(({ spielort }) => spielort))),
);
