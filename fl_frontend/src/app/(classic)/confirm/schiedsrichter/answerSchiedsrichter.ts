"use server";

import { redirect } from "next/navigation";

import { z } from "zod";

import { action, SCHIEDSRICHTER_CONSENTS } from "@/core/action";
import { refusedAs } from "@/core/errors";
import { schiedsrichterGetConfirmationView, schiedsrichterPostConfirmation, schiedsrichterPostDecline } from "@/core/generated/client/sdk";
import { SchiedsrichterPostConfirmationBody } from "@/core/generated/zod/inputs";
import { forgetMailedLink } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";

import { END, entryDoneAt, LINK_INVALID } from "../ends";
import { alreadyDone, CONFIRMED, linkViewOf, SPENT } from "../linkView";

import type { EndState } from "@/kit/MailedPage";
import type { DoneEnd } from "../ends";

const { shape } = SchiedsrichterPostConfirmationBody;

/** The objection posts the token alone, whatever the fields hold, since an objection hands nothing over. */
const Answer = z.discriminatedUnion("act", [
  z.object({
    act: z.literal("primary"),
    token: shape.token,
    first_name: shape.first_name,
    last_name: shape.last_name,
    phone: shape.phone,
    birth_date: shape.birth_date,
    text_version: shape.text_version,
    ...SCHIEDSRICHTER_CONSENTS,
    // A declaration nothing stores, so the press needs it ticked and the write is sent nothing of it.
    schein_held: z.literal("on"),
  }),
  z.object({ act: z.literal("secondary"), token: shape.token }),
]);

/** Read off the link's view, since the refusal names no day. */
async function confirmationStanding(token: string): Promise<EndState> {
  const view = await linkViewOf(schiedsrichterGetConfirmationView({ token }));
  if (view?.state !== "confirmed") return LINK_INVALID;
  await forgetMailedLink(ROUTES.schiedsrichterConfirmation.path());
  return alreadyDone(view.answered_at, "confirmed", END.confirmed);
}

export const answerSchiedsrichter = action({
  lane: "public",
  name: "answerSchiedsrichter",
  input: Answer,
  exempt: "mailedLink",
  // Each is judged again by the write, the names and number by their patterns and the age on the write's own day.
  boxes: ["first_name", "last_name", "phone", "birth_date"],
  run: async (answer): Promise<{ ok: true; value: EndState }> => {
    let end: DoneEnd = answer.act === "secondary" ? "objected" : "confirmed";
    try {
      if (answer.act === "secondary") {
        await schiedsrichterPostDecline({ token: answer.token });
      } else {
        const { act: _, schein_held: __, ...confirmation } = answer;
        await schiedsrichterPostConfirmation(confirmation);
      }
    } catch (error) {
      if (refusedAs(error, SPENT)) return { ok: true, value: LINK_INVALID };
      if (!refusedAs(error, CONFIRMED)) throw error;
      if (answer.act === "secondary") return { ok: true, value: await confirmationStanding(answer.token) };
      // The earlier confirmation's choices stand, not the ones this press carried.
      end = "kept";
    }
    await forgetMailedLink(ROUTES.schiedsrichterConfirmation.path());
    redirect(entryDoneAt(ROUTES.schiedsrichterConfirmationDone.path(), end));
  },
});
