import { cache } from "react";

import { orMissing } from "@/core/errors";
import { spieltageGetSpieltagAdmin } from "@/core/generated/client/sdk";
import { runAdminRead } from "@/shared/utils/adminRead";

import type { FLSpieltagAdminResponse } from "@/core/generated/client/types";

/** A planned season's included; `null` where no matchday holds the id, which the editor answers with its not-found page. */
export const getAdminSpieltag = cache(async (spieltagId: string): Promise<FLSpieltagAdminResponse | null> =>
  runAdminRead(() => orMissing(spieltageGetSpieltagAdmin(spieltagId))),
);
