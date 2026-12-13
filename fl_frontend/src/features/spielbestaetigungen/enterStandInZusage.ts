"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { spielbestaetigungenEnterStandInZusage } from "@/core/generated/client/sdk";
import { SpielbestaetigungenEnterStandInZusageBody, SpielbestaetigungenEnterStandInZusageParams } from "@/core/generated/zod/inputs";

/**
 * Records that the referee booked on a fixture no pass will ask them about, a match-day stand-in, agreed elsewhere, the
 * reason saying how it reached the league; posted as the fixture's `id`, since the referee holds no row of their own.
 * A row of theirs or a request day since the page was read is refused as stale.
 */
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
