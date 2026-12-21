"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { teamsPostKaderRelease } from "@/core/generated/client/sdk";
import { TeamsPostKaderReleaseParams } from "@/core/generated/zod/inputs";

export const releaseKader = action({
  lane: "admin",
  name: "releaseKader",
  input: z.object(TeamsPostKaderReleaseParams.shape),
  run: async ({ team_id, saison_id }) => {
    await teamsPostKaderRelease(team_id, saison_id);
    return { ok: true, value: undefined };
  },
});
