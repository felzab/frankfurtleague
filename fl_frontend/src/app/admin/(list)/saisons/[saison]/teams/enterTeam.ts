"use server";

import { z } from "zod";

import { action, blankIsNull } from "@/core/action";
import { teamsPostTeamEntry } from "@/core/generated/client/sdk";
import { TeamsPostTeamEntryBody, TeamsPostTeamEntryParams } from "@/core/generated/zod/inputs";

const { shape } = TeamsPostTeamEntryBody;

export const enterTeam = action({
  lane: "admin",
  name: "enterTeam",
  input: z.object({
    saison_id: TeamsPostTeamEntryParams.shape.saison_id,
    team_id: shape.team_id,
    gruppe: shape.gruppe,
    trikot_farbe: blankIsNull(shape.trikot_farbe),
  }),
  boxes: ["team_id", "trikot_farbe"],
  run: async ({ saison_id, ...body }) => {
    await teamsPostTeamEntry(saison_id, body);
    return { ok: true, value: undefined };
  },
});
