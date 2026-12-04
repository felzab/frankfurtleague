"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { z } from "zod";

import { action, PAGE_HOLDER, ticked, withPostedLabels } from "@/core/action";
import { deleteOwnAccount, DeletionOutcomeUnknown, requestAccountDeletion } from "@/core/auth/accounts";
import { endOtherSessions } from "@/core/auth/accountSessions";
import { COPY } from "@/core/copy/shared";
import {
  accountDeleteAddressChange,
  accountPostAddressChange,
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
import { logger } from "@/core/logging";
import { forgetMailedLink } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { SignInAddressSchema } from "@/features/auth/schemas";
import { linkInvalid } from "@/kit/mailedLinkState";
import { TO_ACCOUNT } from "@/kit/StatusCard";

import type { LaneAnswer } from "@/core/action";
import type { FLKontaktKenntnisnahmeScope } from "@/core/generated/client/types";
import type { EndState } from "@/kit/MailedPage";

/** An act that posts no field but its page's holder: the signed-in session names everything it acts on. */
const HOLDER_ALONE = z.object(PAGE_HOLDER);

export const eraseAccount = action({
  lane: "person",
  claim: "account",
  passkey: true,
  name: "eraseAccount",
  // The library's own token, which no backend schema publishes: one line of letters, digits, `-` and `_`.
  input: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/), ...PAGE_HOLDER }),
  run: async ({ token }, { subject }): Promise<LaneAnswer<EndState>> => {
    // Refused before the library spends the link, so the same link completes after a handover.
    if (subject.records.admin_tier === "owner") {
      return { ok: false, reason: SERVER_COPY.refusalLine.owner_erasure };
    }

    let outcome: Awaited<ReturnType<typeof deleteOwnAccount>>;
    try {
      outcome = await deleteOwnAccount(token, await headers());
    } catch (failed) {
      if (!(failed instanceof DeletionOutcomeUnknown)) throw failed;
      // A fault past the spent link with its outcome unknown, so a press again is safe, the link being spent.
      logger.error("account.deletion_outcome_unknown", undefined, { name: failed.cause instanceof Error ? failed.cause.name : "unknown" });
      return { ok: false, reason: COPY.shared.failure.unexpected };
    }
    // Refused by the library, or spent on a press the backend's erasure refused: nothing was erased.
    if (outcome !== "deleted") {
      return { ok: true, value: linkInvalid(TO_ACCOUNT) };
    }

    await forgetMailedLink(ROUTES.accountErasure.path());
    // Next renders the posting page again after an action writes a cookie, and the session's is deleted, so a redirect
    // renders the destination alone.
    redirect(ROUTES.accountErased.path());
  },
});

/**
 * The touch is the one check guarding it, since the backend judges no fresh sign-in, and the start answers alike
 * whatever the new address holds, so it tells nobody which addresses hold an account.
 */
export const startAddressChange = action({
  lane: "person",
  claim: "account",
  passkey: true,
  dryRun: true,
  name: "startAddressChange",
  input: z.object({ email: SignInAddressSchema, ...PAGE_HOLDER }),
  boxes: ["email"],
  examples: { email: COPY.shared.field.exampleAddress },
  run: async ({ email }, { dryRun }) => {
    await accountPostAddressChange({ email }, { dry_run: dryRun });
    return { ok: true, value: undefined };
  },
});

/** The withdrawal hands nothing over, so it asks no touch. */
export const withdrawAddressChange = action({
  lane: "person",
  claim: "account",
  name: "withdrawAddressChange",
  input: HOLDER_ALONE,
  run: async () => {
    await accountDeleteAddressChange();
    return { ok: true, value: undefined };
  },
});

/**
 * Mailed to the session's own address, never a posted one, and answered alike either way, since the library answers a
 * send that failed as one that went.
 */
export const requestErasure = action({
  lane: "person",
  claim: "account",
  name: "requestErasure",
  input: HOLDER_ALONE,
  run: async () => {
    await requestAccountDeletion(await headers());
    return { ok: true, value: undefined };
  },
});

export const signOutOthers = action({
  lane: "person",
  claim: "account",
  name: "signOutOthers",
  input: HOLDER_ALONE,
  run: async (_, { served }) => {
    await endOtherSessions(served.user.id, served.session.id);
    // The sign-in store holds what changed, past every cached read: the device count is read again.
    refresh();
    return { ok: true, value: undefined };
  },
});

// A consent box posts both choices with the labels and the evidence its page was served, so a press on an older page is
// refused rather than stamped, and only Konto's page reaches it, so an administrator's mailbox changes none.

function consentOf(raw: unknown): unknown {
  const labelled = withPostedLabels(raw);
  if (typeof labelled !== "object" || labelled === null) return labelled;
  const posted = labelled as Readonly<Record<string, unknown>>;
  return { ...posted, evidence_state: { scope: posted["evidence_state.scope"] ?? null, media: posted["evidence_state.media"] ?? null } };
}

const BOX = { media: ticked, ...PAGE_HOLDER };

const whatsapp = ticked.transform((given): FLKontaktKenntnisnahmeScope => (given ? "kontakt_data_whatsapp" : "kontakt_data"));

const Consent = z.preprocess(
  consentOf,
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
export const saveConsent = action({
  lane: "person",
  claim: "account",
  name: "saveConsent",
  input: Consent,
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
