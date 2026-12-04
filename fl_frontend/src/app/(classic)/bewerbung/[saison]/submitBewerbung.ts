"use server";

import { z } from "zod";

import { action } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { bewerbungenPostBewerbung } from "@/core/generated/client/sdk";
import { BewerbungenPostBewerbungBody } from "@/core/generated/zod/inputs";
import { IDEMPOTENCY_KEY_FIELD, IDEMPOTENCY_KEY_HEADER } from "@/core/idempotencyKey";
import { KONTAKT_SEATS } from "@/features/teams/constants";

import { applicationOf } from "./application";
import { SUBMITTED } from "./ends";

import type { Copy } from "@/core/copy";
import type { FLBewerbungKontaktpersonPayload } from "@/core/generated/client/types";

const { exampleFirstName, exampleLastName, examplePhone } = COPY.shared.field;
const { houseNumberExample, postcodeExample } = COPY.shared.address;

const eachSeat = <Field extends keyof FLBewerbungKontaktpersonPayload>(field: Field) =>
  KONTAKT_SEATS.map((seat) => `kontakte.${seat}.${field}` as const);

const exampleOfEachSeat = (field: keyof FLBewerbungKontaktpersonPayload, example: Copy) =>
  Object.fromEntries(eachSeat(field).map((box) => [box, example]));

const Application = z.preprocess(
  applicationOf,
  BewerbungenPostBewerbungBody.extend({
    // A club picked, or none sent beside a new school: judged as absent rather than empty, so its box is required
    // wherever the picker posts, which it does only while it is the answer.
    team_id: BewerbungenPostBewerbungBody.shape.team_id.options[0].optional().transform((id) => id ?? null),
    [IDEMPOTENCY_KEY_FIELD]: z.uuid(),
  }),
);

export const submitBewerbung = action({
  lane: "public",
  // Public by necessity, and this write mails three addresses its sender names, so the bot check answers first.
  botCheck: true,
  name: "submitBewerbung",
  input: Application,
  boxes: [...eachSeat("email"), ...eachSeat("phone"), "schule.team_name", "schule.website_url"],
  // The squad's rule refuses its group as a whole, and its phrase stands under the count it bounds.
  paths: { kader: "kader.good_spieler" },
  examples: {
    ...exampleOfEachSeat("first_name", exampleFirstName),
    ...exampleOfEachSeat("last_name", exampleLastName),
    ...exampleOfEachSeat("phone", examplePhone),
    "schule.address.postcode": postcodeExample,
    "schule.address.house_number": houseNumberExample,
  },
  run: async ({ [IDEMPOTENCY_KEY_FIELD]: key, ...application }) => {
    // The form's key: a press whose answer was lost, sent again unchanged, finds its application rather than making a second.
    await bewerbungenPostBewerbung(application, { headers: { [IDEMPOTENCY_KEY_HEADER]: key } });
    return { ok: true, value: SUBMITTED };
  },
});
