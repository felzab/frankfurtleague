"use server";

import { z } from "zod";

import { action, blankIsNull, numberBox, PAGE_HOLDER } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { schiedsrichterPostSchiedsrichter } from "@/core/generated/client/sdk";
import { SchiedsrichterPostSchiedsrichterBody } from "@/core/generated/zod/inputs";

const { shape } = SchiedsrichterPostSchiedsrichterBody;
const kontakt = shape.kontakt.shape;

/** An empty box but the name's is no value. */
const SchiedsrichterForm = z.object({
  name: shape.name,
  email: blankIsNull(kontakt.email),
  phone: blankIsNull(kontakt.phone),
  schule: blankIsNull(shape.schule),
  default_payment: numberBox(shape.default_payment),
  ...PAGE_HOLDER,
});

/**
 * Behind the passkey touch, since the entry hands the referee's area to the address it stores; the dry run refuses a
 * name another referee holds, or an address the backend cannot mail, on its box before the touch.
 */
export const createSchiedsrichter = action({
  lane: "admin",
  passkey: true,
  dryRun: true,
  name: "createSchiedsrichter",
  input: SchiedsrichterForm,
  boxes: ["name"],
  paths: { "kontakt.email": "email" },
  examples: { name: COPY.shared.field.exampleName, phone: COPY.shared.field.examplePhone },
  run: async ({ name, email, phone, schule, default_payment }, { dryRun }) => {
    const created = await schiedsrichterPostSchiedsrichter({ name, kontakt: { email, phone }, schule, default_payment }, { dry_run: dryRun });
    // A passing dry run answers 204, which the client reads as no body: nothing was created to name.
    if (!created) return { ok: true, value: undefined };
    // The mailbox as the backend stores and mails it, so the note spells it as the editor later shows it.
    return { ok: true, value: undefined, note: ADMIN_COPY.sentTo(created.confirmation.email) };
  },
});
