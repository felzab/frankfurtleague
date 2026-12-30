"use server";

import { z } from "zod";

import { action, PAGE_HOLDER, PERSON_CONSENTS, SCHIEDSRICHTER_CONSENTS, SEAT_CONSENTS } from "@/core/action";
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

import type { FLEinwilligungChoice } from "@/core/generated/client/types";

/**
 * The choices the page showed as given, posted unseen: a save sends the boxes the person moved off them, and the write
 * refuses a page showing anything but what is stored.
 */
const DRAWN = {
  shown: z
    .string()
    .transform((given) => given.split(",").filter((choice) => choice !== ""))
    .pipe(SpielerPatchEinwilligungBody.shape.shown),
  ...PAGE_HOLDER,
};

const Einwilligung = z.discriminatedUnion("kind", [
  SpielerPatchEinwilligungBody.extend({ kind: z.literal("spieler"), ...PERSON_CONSENTS, ...DRAWN }),
  RegistrierungenPatchEinwilligungParams.extend({
    text_version: RegistrierungenPatchEinwilligungBody.shape.text_version,
    kind: z.literal("registrierung"),
    ...PERSON_CONSENTS,
    ...DRAWN,
  }),
  SchiedsrichterPatchEinwilligungParams.extend({
    text_version: SchiedsrichterPatchEinwilligungBody.shape.text_version,
    kind: z.literal("schiedsrichter"),
    ...SCHIEDSRICHTER_CONSENTS,
    ...DRAWN,
  }),
  TeamsPatchEinwilligungParams.extend({
    text_version: TeamsPatchEinwilligungBody.shape.text_version,
    kind: z.literal("seat"),
    ...SEAT_CONSENTS,
    ...DRAWN,
  }),
  BewerbungenPatchEinwilligungParams.extend({
    text_version: BewerbungenPatchEinwilligungBody.shape.text_version,
    kind: z.literal("bewerbung"),
    ...SEAT_CONSENTS,
    ...DRAWN,
  }),
]);

/** `null` for a box left as the page drew it. */
const movedIn = <Choice extends FLEinwilligungChoice, Label>(
  boxes: Readonly<Record<Choice, unknown>>,
  press: Readonly<Record<NoInfer<Choice>, boolean>> & { readonly shown: FLEinwilligungChoice[]; readonly text_version: Label },
) => ({
  ...(Object.fromEntries(
    (Object.keys(boxes) as Choice[]).map((choice) => [choice, press[choice] === press.shown.includes(choice) ? null : press[choice]]),
  ) as Record<Choice, boolean | null>),
  shown: press.shown,
  text_version: press.text_version,
});

/**
 * The kind and the ids the page carries unseen are trusted no further than the write checks them again, the backend
 * judging the record the session's own.
 */
export const saveEinwilligung = action({
  lane: "person",
  claim: "account",
  name: "saveEinwilligung",
  input: Einwilligung,
  run: async (press) => {
    switch (press.kind) {
      case "spieler":
        await spielerPatchEinwilligung(movedIn(PERSON_CONSENTS, press));
        break;
      // One address may hold several referee rows.
      case "schiedsrichter":
        await schiedsrichterPatchEinwilligung(press.schiedsrichter_id, movedIn(SCHIEDSRICHTER_CONSENTS, press));
        break;
      // A seat holder's own choices for every seat they hold on one team's season, a past season's to withdraw.
      case "seat":
        await teamsPatchEinwilligung(press.team_id, press.saison_id, movedIn(SEAT_CONSENTS, press));
        break;
      // A pupil's withdrawal on their pending registration, whose grant waits on the team's admission.
      case "registrierung":
        await registrierungenPatchEinwilligung(press.registrierung_id, movedIn(PERSON_CONSENTS, press));
        break;
      // A seat holder's withdrawal on a pending application, whose grant is its confirmation page's alone.
      case "bewerbung":
        await bewerbungenPatchEinwilligung(press.bewerbung_id, movedIn(SEAT_CONSENTS, press));
        break;
    }
    return { ok: true, value: undefined };
  },
});
