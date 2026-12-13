"use server";

import { z } from "zod";

import { action, blankIsNull, numberBox, PAGE_HOLDER } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { schiedsrichterPostSchiedsrichter } from "@/core/generated/client/sdk";
import { SchiedsrichterPostSchiedsrichterBody } from "@/core/generated/zod/inputs";

const { shape } = SchiedsrichterPostSchiedsrichterBody;

/** The address and the fee: the referee gives their name and telephone number on their confirmation. */
const SchiedsrichterForm = z.object({
  email: blankIsNull(shape.email),
  default_payment: numberBox(shape.default_payment),
  ...PAGE_HOLDER,
});

/**
 * Behind the passkey touch, since the entry hands the referee's area to the address it stores; the dry run refuses an
 * address a live referee holds, or one the backend cannot mail, on its box before the touch.
 */
export const createSchiedsrichter = action({
  lane: "admin",
  passkey: true,
  dryRun: true,
  name: "createSchiedsrichter",
  input: SchiedsrichterForm,
  boxes: ["email"],
  run: async ({ email, default_payment }, { dryRun }) => {
    // No club yet: the league's entry names one once the editor offers it.
    const created = await schiedsrichterPostSchiedsrichter({ email, team_id: null, default_payment }, { dry_run: dryRun });
    // A passing dry run answers 204, which the client reads as no body: nothing was created to name.
    if (!created) return { ok: true, value: undefined };
    // The mailbox as the backend stores and mails it, so the note spells it as the editor later shows it.
    return { ok: true, value: undefined, note: ADMIN_COPY.sentTo(created.confirmation.email) };
  },
});
