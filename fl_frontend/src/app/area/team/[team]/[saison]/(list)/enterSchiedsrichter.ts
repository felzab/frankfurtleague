"use server";

import { z } from "zod";

import { action, blankIsNull } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { schiedsrichterPostClubSchiedsrichter } from "@/core/generated/client/sdk";
import { SchiedsrichterPostClubSchiedsrichterBody, SchiedsrichterPostClubSchiedsrichterParams } from "@/core/generated/zod/inputs";

/**
 * The backend judges the seat on the club and the address in its transaction: an address another live referee holds is
 * refused on its box, and one the club's own unanswered referee holds has that referee's link sent again.
 */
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
