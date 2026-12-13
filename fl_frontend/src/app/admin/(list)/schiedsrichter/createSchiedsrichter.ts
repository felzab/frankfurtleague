"use server";

import { z } from "zod";

import { action, blankIsNull, numberBox, PAGE_HOLDER } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { schiedsrichterPostSchiedsrichter } from "@/core/generated/client/sdk";
import { SchiedsrichterPostSchiedsrichterBody } from "@/core/generated/zod/inputs";

const { shape } = SchiedsrichterPostSchiedsrichterBody;

/** The address, the club and the fee: the referee gives their name and telephone number on their confirmation. */
const SchiedsrichterForm = z.object({
  email: blankIsNull(shape.email),
  // „Keines“ is the empty choice, a referee of no club.
  team_id: blankIsNull(shape.team_id),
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
  run: async ({ email, team_id, default_payment }, { dryRun }) => {
    const created = await schiedsrichterPostSchiedsrichter({ email, team_id, default_payment }, { dry_run: dryRun });
    // A passing dry run answers 204, which the client reads as no body: nothing was created to name.
    if (!created) return { ok: true, value: undefined };
    // The mailbox as the backend stores and mails it, so the note spells it as the editor later shows it.
    return { ok: true, value: undefined, note: COPY.shared.toast.sentTo(created.confirmation.email) };
  },
});
