"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { saisonsPostSaison } from "@/core/generated/client/sdk";
import { SaisonsPostSaisonBody } from "@/core/generated/zod/inputs";

const { shape } = SaisonsPostSaisonBody;

const CreateSaisonForm = z.object({
  start_date: shape.start_date,
  end_date: shape.end_date,
});

/** The backend names the season by its days' year and carries on the newest one's rules, so the form sends its two days alone. */
export const createSaison = action({
  lane: "admin",
  name: "createSaison",
  input: CreateSaisonForm,
  boxes: ["start_date", "end_date"],
  run: async (form) => {
    await saisonsPostSaison(form);
    return { ok: true, value: undefined };
  },
});
