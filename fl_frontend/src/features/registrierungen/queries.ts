import { cache } from "react";

import { registrierungenGetOpenRegistrierungen } from "@/core/generated/client/sdk";
import { runPersonRead } from "@/shared/utils/personRead";

import type { FLOpenRegistrierungenResponse } from "@/core/generated/client/types";

export const getOpenRegistrierungen = cache(async (teamId: string, saisonId: string): Promise<FLOpenRegistrierungenResponse> =>
  runPersonRead(() => registrierungenGetOpenRegistrierungen(teamId, saisonId)),
);
