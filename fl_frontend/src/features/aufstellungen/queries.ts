import { cache } from "react";

import { orMissing } from "@/core/errors";
import { aufstellungenGetAufstellung, aufstellungenGetAufstellungSelf } from "@/core/generated/client/sdk";
import { runAdminRead } from "@/shared/utils/adminRead";
import { runPersonRead } from "@/shared/utils/personRead";

import type { FLAufstellungResponse } from "@/core/generated/client/types";

/** `null` for a fixture that does not exist or does not field the club, which the page answers as not found. */
export const getAufstellung = cache(async (spielId: string, teamId: string): Promise<FLAufstellungResponse | null> =>
  runAdminRead(() => orMissing(aufstellungenGetAufstellung(spielId, teamId))),
);

export const getAufstellungSelf = cache(async (spielId: string, teamId: string): Promise<FLAufstellungResponse | null> =>
  runPersonRead(() => orMissing(aufstellungenGetAufstellungSelf(spielId, teamId))),
);
