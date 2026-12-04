"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { spielbestaetigungenEnterSpielbestaetigung } from "@/core/generated/client/sdk";
import { SpielbestaetigungenEnterSpielbestaetigungBody, SpielbestaetigungenEnterSpielbestaetigungParams } from "@/core/generated/zod/inputs";

/**
 * Records that a party agreed to its fixture's date elsewhere than signed in, with the reason saying how it reached the
 * league; a row answered, closed or left by its fixture since the page was read is refused as stale.
 */
export const enterZusage = action({
  lane: "admin",
  name: "enterZusage",
  input: z.object({
    id: SpielbestaetigungenEnterSpielbestaetigungParams.shape.spielbestaetigung_id,
    reason: SpielbestaetigungenEnterSpielbestaetigungBody.shape.reason,
  }),
  run: async ({ id, reason }) => {
    await spielbestaetigungenEnterSpielbestaetigung(id, { reason });
    return { ok: true, value: undefined };
  },
});
