"use server";

import { redirect } from "next/navigation";

import { z } from "zod";

import { action, ticked, withPostedLabels } from "@/core/action";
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
const Answer = z.preprocess(
  withPostedLabels,
  z.discriminatedUnion("act", [
    z.object({
      act: z.literal("primary"),
      token: shape.token,
      birth_date: shape.birth_date,
      scope: shape.scope,
      media: ticked,
      text_versions: shape.text_versions,
    }),
    z.object({ act: z.literal("secondary"), token: shape.token }),
  ]),
);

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
  // The age the write judges on its own day, which the boxes bound before the send by the page's day: the birthdate's
  // range and the media switch's floor, each on its box from the bounds the refusal carries.
  boxes: ["birth_date", "media"],
  run: async (answer): Promise<{ ok: true; value: EndState }> => {
    let end: DoneEnd = answer.act === "secondary" ? "objected" : "confirmed";
    try {
      if (answer.act === "secondary") {
        await schiedsrichterPostDecline({ token: answer.token });
      } else {
        const { token, birth_date: birthDate, scope, media, text_versions } = answer;
        await schiedsrichterPostConfirmation({ token, birth_date: birthDate, scope, media, text_versions });
      }
    } catch (error) {
      if (refusedAs(error, SPENT)) return { ok: true, value: LINK_INVALID };
      if (!refusedAs(error, CONFIRMED)) throw error;
      if (answer.act === "secondary") return { ok: true, value: await confirmationStanding(answer.token) };
      // The earlier confirmation's choices stand, not the ones this press carried.
      end = "kept";
    }
    await forgetMailedLink(ROUTES.schiedsrichterConfirmation.path());
    // The link's page, rendered again on the forgotten link, would title the tab and a reload as a link no longer valid.
    redirect(entryDoneAt(ROUTES.schiedsrichterConfirmationDone.path(), end));
  },
});
