"use server";

import { z } from "zod";

import { action, ticked } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { identityPostWithdrawal } from "@/core/generated/client/sdk";
import { FLWithdrawalChoice } from "@/core/generated/client/types";
import { IdentityPostWithdrawalBody } from "@/core/generated/zod/inputs";
import { SERVER_COPY } from "@/core/serverCopy";

import type { Copy } from "@/core/copy";
import type { FLEinwilligungWithdrawalReport } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";

const WORDS = ADMIN_COPY.withdrawal;

/** The kinds of record a fact's value can name, in the order it names them, each as the erasure's counts name it. */
const KINDS = [
  [COPY.shared.spieler, "spieler"],
  [COPY.shared.schiedsrichter, "schiedsrichter"],
  [ADMIN_COPY.erasure.count.teamSeats, "kontakt_seats"],
  [ADMIN_COPY.erasure.count.bewerbungSeats, "bewerbung_seats"],
  [COPY.page.registrierungen, "registrierungen"],
] as const satisfies ReadonlyArray<readonly [Copy, keyof FLEinwilligungWithdrawalReport]>;

/** A choice missing here fails to type, since the question reads the form by the list that names the page's boxes. */
const WithdrawalForm = z.object({
  email: IdentityPostWithdrawalBody.shape.email,
  name: ticked,
  whatsapp: ticked,
  media: ticked,
});

/**
 * One row per choice the entry ends anywhere, labelled as its box is, with the kinds it ends on: a row per kind would
 * list choices, and the „und“ inside „Fotos und Videos“ would blur where one ends.
 */
const factsOf = (report: FLEinwilligungWithdrawalReport): Fact[] =>
  Object.values(FLWithdrawalChoice).flatMap((choice) => {
    const kinds = KINDS.filter(([, kind]) => report[kind].includes(choice)).map(([label]) => label);
    return kinds.length === 0 ? [] : [{ label: WORDS.choice[choice], value: WORDS.ended(kinds) }];
  });

/** Read from the entry's dry run, by choice and kind and never by name. */
export const readWithdrawal = action({
  lane: "admin",
  name: "readWithdrawal",
  input: WithdrawalForm,
  boxes: ["email"],
  examples: { email: COPY.shared.field.exampleAddress },
  run: async (form) => {
    const choices = Object.values(FLWithdrawalChoice).filter((choice) => form[choice]);
    if (choices.length === 0) return { ok: false, reason: SERVER_COPY.actAnswer.withdrawal.noneChosen };
    const facts = factsOf(await identityPostWithdrawal({ email: form.email, choices }, { dry_run: true }));
    if (facts.length === 0) return { ok: false, reason: SERVER_COPY.actAnswer.withdrawal.nothingGranted };
    return {
      ok: true,
      value: { question: { subject: WORDS.object, consequence: WORDS.consequence, facts }, input: { email: form.email, choices } },
    };
  },
});

/** No passkey touch, since a withdrawal only withholds and the touch guards a fixed list of acts it is not on. */
export const enterWithdrawal = action({
  lane: "admin",
  name: "enterWithdrawal",
  input: IdentityPostWithdrawalBody,
  boxes: ["email"],
  examples: { email: COPY.shared.field.exampleAddress },
  run: async (entry) => {
    await identityPostWithdrawal(entry);
    return { ok: true, value: undefined };
  },
});
