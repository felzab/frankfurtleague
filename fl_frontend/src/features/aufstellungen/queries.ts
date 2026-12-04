import { cache } from "react";

import { orMissing } from "@/core/errors";
import { aufstellungenGetAufstellung, aufstellungenGetAufstellungSelf } from "@/core/generated/client/sdk";
import { runAdminRead } from "@/shared/utils/adminRead";
import { runPersonRead } from "@/shared/utils/personRead";

import type { FLAufstellungResponse } from "@/core/generated/client/types";

/**
 * One club's line-up screen for one fixture, as an administrator reads it: the same screen a seat holder reads. `null`
 * for a fixture that does not exist or does not field the club, which the page answers as not found.
 */
export const getAufstellung = cache(async (spielId: string, teamId: string): Promise<FLAufstellungResponse | null> =>
  runAdminRead(() => orMissing(aufstellungenGetAufstellung(spielId, teamId))),
);

/**
 * One club's line-up screen for one fixture, as a seat holder of the club reads it: the fixture, the squad, the stored
 * line-up and its marks. `null` for a fixture that does not exist or does not field the club, which the page answers as
 * not found.
 */
export const getAufstellungSelf = cache(async (spielId: string, teamId: string): Promise<FLAufstellungResponse | null> =>
  runPersonRead(() => orMissing(aufstellungenGetAufstellungSelf(spielId, teamId))),
);
