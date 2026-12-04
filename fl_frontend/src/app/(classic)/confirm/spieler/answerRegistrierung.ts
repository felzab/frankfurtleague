"use server";

import { redirect } from "next/navigation";

import { z } from "zod";

import { action, ticked, withPostedLabels } from "@/core/action";
import { refusedAs } from "@/core/errors";
import { registrierungenPostConfirmation } from "@/core/generated/client/sdk";
import { RegistrierungenPostConfirmationBody } from "@/core/generated/zod/inputs";
import { forgetMailedLink } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";

import { entryDoneAt, LINK_INVALID } from "../ends";
import { CONFIRMED, SPENT } from "../linkView";

import type { EndState } from "@/kit/MailedPage";
import type { RegistrierungEnd } from "../ends";

const { shape } = RegistrierungenPostConfirmationBody;

const Answer = z.preprocess(
  withPostedLabels,
  z.object({
    token: shape.token,
    birth_date: shape.birth_date,
    scope: shape.scope,
    media: ticked,
    text_versions: shape.text_versions,
  }),
);

export const answerRegistrierung = action({
  lane: "public",
  name: "answerRegistrierung",
  input: Answer,
  exempt: "mailedLink",
  // The age the write judges on its own day, which the boxes bound before the send by the page's day: the birthdate's
  // range and the media switch's floor, each on its box from the bounds the refusal carries.
  boxes: ["birth_date", "media"],
  run: async ({ token, birth_date: birthDate, scope, media, text_versions }): Promise<{ ok: true; value: EndState }> => {
    let end: RegistrierungEnd = "confirmed";
    try {
      await registrierungenPostConfirmation({ token, birth_date: birthDate, scope, media, text_versions });
    } catch (error) {
      if (refusedAs(error, SPENT)) return { ok: true, value: LINK_INVALID };
      if (!refusedAs(error, CONFIRMED)) throw error;
      // The earlier confirmation's choices stand, not the ones this press carried.
      end = "kept";
    }
    await forgetMailedLink(ROUTES.registrierungConfirmation.path());
    // The link's page, rendered again on the forgotten link, would title the tab and a reload as a link no longer valid.
    redirect(entryDoneAt(ROUTES.registrierungConfirmationDone.path(), end));
  },
});
