"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { teamsPostKaderRelease } from "@/core/generated/client/sdk";
import { TeamsPostKaderReleaseParams } from "@/core/generated/zod/inputs";

/** A press over a squad with nobody waiting any more was read before another release, which the page read again shows. */
export const releaseKader = action({
  lane: "admin",
  name: "releaseKader",
  input: z.object(TeamsPostKaderReleaseParams.shape),
  run: async ({ team_id, saison_id }) => {
    const { released } = await teamsPostKaderRelease(team_id, saison_id);
    return released === 0 ? { ok: false, reason: COPY.shared.failure.stale } : { ok: true, value: undefined };
  },
});
