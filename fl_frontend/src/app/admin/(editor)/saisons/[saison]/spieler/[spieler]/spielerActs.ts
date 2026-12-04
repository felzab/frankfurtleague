"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { spielerDeleteSaisonSpieler, spielerReactivateSaisonSpieler } from "@/core/generated/client/sdk";
import { SpielerDeleteSaisonSpielerParams, SpielerReactivateSaisonSpielerParams } from "@/core/generated/zod/inputs";

export const deregisterSpieler = action({
  lane: "admin",
  name: "deregisterSpieler",
  input: z.object({
    id: SpielerDeleteSaisonSpielerParams.shape.spieler_id,
    saison: SpielerDeleteSaisonSpielerParams.shape.saison_id,
  }),
  run: async ({ id, saison }) => {
    await spielerDeleteSaisonSpieler(id, saison);
    return { ok: true, value: undefined };
  },
});

/** A club a replacement took out of the season since is a stale page, whose reload shows the page's lock. */
export const reactivateSpieler = action({
  lane: "admin",
  name: "reactivateSpieler",
  input: z.object({
    id: SpielerReactivateSaisonSpielerParams.shape.spieler_id,
    saison: SpielerReactivateSaisonSpielerParams.shape.saison_id,
  }),
  run: async ({ id, saison }) => {
    await spielerReactivateSaisonSpieler(id, saison);
    return { ok: true, value: undefined };
  },
});
