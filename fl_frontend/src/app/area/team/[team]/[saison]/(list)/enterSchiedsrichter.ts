"use server";

import { z } from "zod";

import { action, blankIsNull } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { schiedsrichterPostClubSchiedsrichter } from "@/core/generated/client/sdk";
import { SchiedsrichterPostClubSchiedsrichterBody, SchiedsrichterPostClubSchiedsrichterParams } from "@/core/generated/zod/inputs";

/** The address alone: a refusal of it lands on its box, and a link sent again gets its own toast. */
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
    const { sent_again } = await schiedsrichterPostClubSchiedsrichter(team_id, saison_id, { email });
    // A link sent again entered nobody, so its toast says what the press did instead.
    return sent_again
      ? { ok: true, value: undefined, done: COPY.shared.toast.linkSent }
      : { ok: true, value: undefined, note: COPY.shared.toast.sentTo(email) };
  },
});
