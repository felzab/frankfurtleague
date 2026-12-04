"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { spielorteDeleteSpielort, spielorteReactivateSpielort } from "@/core/generated/client/sdk";
import { SpielorteDeleteSpielortParams, SpielorteReactivateSpielortParams } from "@/core/generated/zod/inputs";

/** A venue still booked for a match to come is refused, the sentence naming the matches to move first. */
export const retireSpielort = action({
  lane: "admin",
  name: "retireSpielort",
  input: z.object({ id: SpielorteDeleteSpielortParams.shape.spielort_id }),
  run: async ({ id }) => {
    await spielorteDeleteSpielort(id);
    return { ok: true, value: undefined };
  },
});

export const reactivateSpielort = action({
  lane: "admin",
  name: "reactivateSpielort",
  input: z.object({ id: SpielorteReactivateSpielortParams.shape.spielort_id }),
  run: async ({ id }) => {
    await spielorteReactivateSpielort(id);
    return { ok: true, value: undefined };
  },
});
