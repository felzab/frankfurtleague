"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { spielbestaetigungenEnterStandInZusage } from "@/core/generated/client/sdk";
import { SpielbestaetigungenEnterStandInZusageBody, SpielbestaetigungenEnterStandInZusageParams } from "@/core/generated/zod/inputs";

/** Posted as the fixture's `id`, since the stand-in referee holds no row of their own. */
export const enterStandInZusage = action({
  lane: "admin",
  name: "enterStandInZusage",
  input: z.object({
    id: SpielbestaetigungenEnterStandInZusageParams.shape.spiel_id,
    reason: SpielbestaetigungenEnterStandInZusageBody.shape.reason,
  }),
  run: async ({ id, reason }) => {
    await spielbestaetigungenEnterStandInZusage(id, { reason });
    return { ok: true, value: undefined };
  },
});
