"use server";

import { redirect } from "next/navigation";

import { z } from "zod";

import { action, blankIsNull } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { refusedAs } from "@/core/errors";
import { registrierungenPostRegistrierung } from "@/core/generated/client/sdk";
import { RegistrierungenPostRegistrierungBody } from "@/core/generated/zod/inputs";
import { IDEMPOTENCY_KEY_FIELD, IDEMPOTENCY_KEY_HEADER } from "@/core/idempotencyKey";
import { forgetMailedLink } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";

import { LINK_INVALID } from "../confirm/ends";
import { endOf, readInvitation } from "./invitation";

import type { Code } from "@/core/generated/client/types";

const { shape } = RegistrierungenPostRegistrierungBody;
const { exampleFirstName, exampleLastName } = COPY.shared.field;

const Registrierung = z.object({
  token: shape.token,
  first_name: shape.first_name,
  last_name: shape.last_name,
  email: shape.email,
  nummer: blankIsNull(shape.nummer),
  position: blankIsNull(shape.position),
  stufe: blankIsNull(shape.stufe),
  // Required as the box's own tick, „on“, so the press asks for it on its box rather than the write refusing it.
  spielordnung_accepted: z.literal("on").transform(() => true as const),
  [IDEMPOTENCY_KEY_FIELD]: z.uuid(),
});

/** The refusals saying that what the link opens has moved since the page was read. */
const MOVED: ReadonlySet<Code> = new Set<Code>([
  "link_invalid",
  "document_not_found",
  "registrierung_closed",
  "kader_full",
  "registrierung_stufe_not_allowed",
]);

const moved = (error: unknown) => refusedAs(error, MOVED);

export const submitRegistrierung = action({
  lane: "public",
  // The link is handed round a class and this write mails the address its sender types, so the bot check answers first.
  botCheck: true,
  name: "submitRegistrierung",
  input: Registrierung,
  boxes: ["email", "nummer"],
  examples: { first_name: exampleFirstName, last_name: exampleLastName },
  run: async ({ [IDEMPOTENCY_KEY_FIELD]: key, ...registrierung }) => {
    try {
      await registrierungenPostRegistrierung(registrierung, { headers: { [IDEMPOTENCY_KEY_HEADER]: key } });
    } catch (error) {
      if (!moved(error)) throw error;
      // Read again, since one code covers both a shut window and a club out of the season.
      const view = await readInvitation(registrierung.token);
      const end = view === null ? LINK_INVALID : endOf(view);
      return end === null ? { ok: false, reason: COPY.shared.failure.stale } : { ok: true, value: end };
    }
    await forgetMailedLink(ROUTES.registrierung.path());
    redirect(ROUTES.registrierungDone.path());
  },
});
