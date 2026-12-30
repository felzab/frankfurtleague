"use server";

import { action } from "@/core/action";
import { aufstellungenPutAufstellung } from "@/core/generated/client/sdk";
import { getAufstellung } from "@/features/aufstellungen/queries";
import { SaveAufstellung, savedOver } from "@/features/aufstellungen/save";

export const saveAufstellung = action({
  lane: "admin",
  name: "saveAdminAufstellung",
  input: SaveAufstellung,
  run: async (save) =>
    savedOver(await getAufstellung(save.id, save.team_id), save, (payload) => aufstellungenPutAufstellung(save.id, save.team_id, payload)),
});
