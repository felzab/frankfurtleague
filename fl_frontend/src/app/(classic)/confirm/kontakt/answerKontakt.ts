"use server";

import { redirect } from "next/navigation";

import { z } from "zod";

import { action, ticked, withPostedLabels } from "@/core/action";
import { refusedAs } from "@/core/errors";
import { bewerbungenGetConfirmationView, bewerbungenPostConfirmation } from "@/core/generated/client/sdk";
import { BewerbungenPostConfirmationBody } from "@/core/generated/zod/inputs";
import { forgetMailedLink } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";

import { END, entryDoneAt, LINK_INVALID } from "../ends";
import { alreadyDone, linkViewOf, SPENT } from "../linkView";

import type { Code } from "@/core/generated/client/types";
import type { EndState } from "@/kit/MailedPage";
import type { DoneEnd, EntryAnswer } from "../ends";

const [given, declined] = BewerbungenPostConfirmationBody.options;

/** The objection posts the token alone, whatever the fields hold, since an objection hands nothing over. */
const Answer = z.preprocess(
  withPostedLabels,
  z.discriminatedUnion("act", [
    z.object({
      act: z.literal("primary"),
      token: given.shape.token,
      birth_date: given.shape.birth_date,
      whatsapp: ticked,
      media: ticked,
      text_versions: given.shape.text_versions,
    }),
    z.object({ act: z.literal("secondary"), token: declined.shape.token }),
  ]),
);

/** The refusal saying the seat's person answered already, in another tab or on another device. */
const ANSWERED: ReadonlySet<Code> = new Set<Code>(["bewerbung_seat_already_answered"]);

/**
 * Read off the link's view, since the refusal names neither the answer nor its day; a person seated afresh is mailed a
 * fresh link, so an answered seat never reads open again on the same token.
 */
async function standingAnswer(token: string): Promise<{ kind: EntryAnswer; answeredAt: string } | null> {
  const view = await linkViewOf(bewerbungenGetConfirmationView({ token }));
  if (view?.state === "confirmed") return { kind: "confirmed", answeredAt: view.answered_at };
  if (view?.state === "declined") return { kind: "objected", answeredAt: view.answered_at };
  return null;
}

async function ended(answer: Parameters<typeof bewerbungenPostConfirmation>[0], kind: EntryAnswer): Promise<{ ok: true; value: EndState }> {
  let end: DoneEnd = kind;
  try {
    await bewerbungenPostConfirmation(answer);
  } catch (error) {
    if (refusedAs(error, SPENT)) return { ok: true, value: LINK_INVALID };
    if (!refusedAs(error, ANSWERED)) throw error;
    const standing = await standingAnswer(answer.token);
    if (standing === null) return { ok: true, value: LINK_INVALID };
    if (standing.kind !== kind) {
      await forgetMailedLink(ROUTES.kontaktConfirmation.path());
      return { ok: true, value: alreadyDone(standing.answeredAt, standing.kind, END[standing.kind]) };
    }
    // The earlier confirmation's choices stand, not the ones this press carried.
    if (kind === "confirmed") end = "kept";
  }
  await forgetMailedLink(ROUTES.kontaktConfirmation.path());
  // The link's page, rendered again on the forgotten link, would title the tab and a reload as a link no longer valid.
  redirect(entryDoneAt(ROUTES.kontaktConfirmationDone.path(), end));
}

export const answerKontakt = action({
  lane: "public",
  name: "answerKontakt",
  input: Answer,
  exempt: "mailedLink",
  // The age the write judges on its own day, which the boxes bound before the send by the page's day: the birthdate's
  // range and the media switch's floor, each on its box from the bounds the refusal carries.
  boxes: ["birth_date", "media"],
  run: async (answer) => {
    if (answer.act === "secondary") return ended({ answer: "declined", token: answer.token }, "objected");
    const { token, birth_date: birthDate, whatsapp, media, text_versions } = answer;
    return ended({ answer: "given", token, birth_date: birthDate, whatsapp, media, text_versions }, "confirmed");
  },
});

/** A closed row takes no confirmation, so its page's one act objects. */
export const objectKontakt = action({
  lane: "public",
  name: "objectKontakt",
  input: z.object({ token: declined.shape.token }),
  exempt: "mailedLink",
  run: async ({ token }) => ended({ answer: "declined", token }, "objected"),
});
