"use server";

import { z } from "zod";

import { action, PAGE_HOLDER, ticked, withPostedLabels } from "@/core/action";
import {
  bewerbungenPatchEinwilligung,
  registrierungenPatchEinwilligung,
  schiedsrichterPatchEinwilligung,
  spielerPatchEinwilligung,
  teamsPatchEinwilligung,
} from "@/core/generated/client/sdk";
import {
  BewerbungenPatchEinwilligungBody,
  BewerbungenPatchEinwilligungParams,
  RegistrierungenPatchEinwilligungBody,
  RegistrierungenPatchEinwilligungParams,
  SchiedsrichterPatchEinwilligungBody,
  SchiedsrichterPatchEinwilligungParams,
  SpielerPatchEinwilligungBody,
  TeamsPatchEinwilligungBody,
  TeamsPatchEinwilligungParams,
} from "@/core/generated/zod/inputs";

import type { FLKontaktKenntnisnahmeScope } from "@/core/generated/client/types";

// A consent box posts both choices with the labels and the evidence its page was served, so a press on an older page is
// refused rather than stamped, and only Konto's page reaches it, so an administrator's mailbox changes none.

function einwilligungOf(raw: unknown): unknown {
  const labelled = withPostedLabels(raw);
  if (typeof labelled !== "object" || labelled === null) return labelled;
  const posted = labelled as Readonly<Record<string, unknown>>;
  return { ...posted, evidence_state: { scope: posted["evidence_state.scope"] ?? null, media: posted["evidence_state.media"] ?? null } };
}

const BOX = { media: ticked, ...PAGE_HOLDER };

const whatsapp = ticked.transform((given): FLKontaktKenntnisnahmeScope => (given ? "kontakt_data_whatsapp" : "kontakt_data"));

const Einwilligung = z.preprocess(
  einwilligungOf,
  z.discriminatedUnion("kind", [
    SpielerPatchEinwilligungBody.extend({ kind: z.literal("spieler"), ...BOX }),
    RegistrierungenPatchEinwilligungParams.extend({ ...RegistrierungenPatchEinwilligungBody.shape, kind: z.literal("registrierung"), ...BOX }),
    SchiedsrichterPatchEinwilligungParams.extend({ ...SchiedsrichterPatchEinwilligungBody.shape, kind: z.literal("schiedsrichter"), ...BOX }),
    TeamsPatchEinwilligungParams.extend({ ...TeamsPatchEinwilligungBody.shape, kind: z.literal("seat"), scope: whatsapp, ...BOX }),
    BewerbungenPatchEinwilligungParams.extend({
      ...BewerbungenPatchEinwilligungBody.shape,
      kind: z.literal("bewerbung"),
      scope: whatsapp,
      ...BOX,
    }),
  ]),
);

const choicesOf = <Press extends { scope: unknown; media: boolean; evidence_state: unknown; text_versions: unknown }>({
  scope,
  media,
  evidence_state,
  text_versions,
}: Press): Pick<Press, "scope" | "media" | "evidence_state" | "text_versions"> => ({ scope, media, evidence_state, text_versions });

/**
 * The kind, the ids, the evidence and the labels the page carries unseen are trusted no further than the write checks
 * them again, the backend judging the record the session's own and the evidence current.
 */
export const saveEinwilligung = action({
  lane: "person",
  claim: "account",
  name: "saveEinwilligung",
  input: Einwilligung,
  boxes: ["media"],
  run: async (press) => {
    switch (press.kind) {
      case "spieler":
        await spielerPatchEinwilligung(choicesOf(press));
        break;
      // One address may hold several referee rows.
      case "schiedsrichter":
        await schiedsrichterPatchEinwilligung(press.schiedsrichter_id, choicesOf(press));
        break;
      // A seat holder's own two choices for every seat they hold on one team's season, a past season's to withdraw.
      case "seat":
        await teamsPatchEinwilligung(press.team_id, press.saison_id, choicesOf(press));
        break;
      // A pupil's withdrawal on their pending registration, whose grant waits on the team's admission.
      case "registrierung":
        await registrierungenPatchEinwilligung(press.registrierung_id, choicesOf(press));
        break;
      // A seat holder's withdrawal on a pending application, whose grant is its confirmation page's alone.
      case "bewerbung":
        await bewerbungenPatchEinwilligung(press.bewerbung_id, choicesOf(press));
        break;
    }
    return { ok: true, value: undefined };
  },
});
