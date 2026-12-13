"use server";

import { z } from "zod";

import { action, blankIsNull } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { schiedsrichterPostClubSchiedsrichter } from "@/core/generated/client/sdk";
import { SchiedsrichterPostClubSchiedsrichterBody, SchiedsrichterPostClubSchiedsrichterParams } from "@/core/generated/zod/inputs";

export const enterSchiedsrichter = action({
  lane: "person",
  claim: "record",
  name: "enterSchiedsrichter",
  input: z.object({
    ...SchiedsrichterPostClubSchiedsrichterParams.shape,
    email: blankIsNull(SchiedsrichterPostClubSchiedsrichterBody.shape.email),
  }),
  boxes: ["email"],
  run: async ({ team_id, saison_id, email }) => {
    const created = await schiedsrichterPostClubSchiedsrichter(team_id, saison_id, { email });
    // The mailbox as the backend stores and mails it, so the note spells it as the club's card later shows it.
    return { ok: true, value: undefined, note: COPY.shared.toast.sentTo(created.confirmation.email) };
  },
});
