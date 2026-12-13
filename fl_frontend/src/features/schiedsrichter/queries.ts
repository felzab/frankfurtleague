import { cache } from "react";

import { orMissing } from "@/core/errors";
import { schiedsrichterGetSchiedsrichter, schiedsrichterGetSchiedsrichterById, schiedsrichterGetSelfSpiele } from "@/core/generated/client/sdk";
import { runAdminRead } from "@/shared/utils/adminRead";
import { runPersonRead } from "@/shared/utils/personRead";

import type {
  FLSchiedsrichterListResponse,
  FLSchiedsrichterSingleResponse,
  FLSchiedsrichterSpieleResponse,
} from "@/core/generated/client/types";

/** Every referee, retired ones included, on the admin tier, as every person's contact details are, the fee being money. */
export const getSchiedsrichter = cache(async (): Promise<FLSchiedsrichterListResponse> =>
  runAdminRead(() => schiedsrichterGetSchiedsrichter()),
);

/** Whatever state the referee is in; an erased one has no row to answer with. */
export const getSchiedsrichterById = cache(async (schiedsrichterId: string): Promise<FLSchiedsrichterSingleResponse | null> =>
  runAdminRead(() => orMissing(schiedsrichterGetSchiedsrichterById(schiedsrichterId))),
);

/** Open work first. */
export async function getOwnSpiele(saisonId: string): Promise<FLSchiedsrichterSpieleResponse> {
  return runPersonRead(() => schiedsrichterGetSelfSpiele(saisonId));
}
