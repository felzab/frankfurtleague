"use server";

import { z } from "zod";

import { action, blankIsNull, fault, numberBox, PAGE_HOLDER } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { schiedsrichterPatchSchiedsrichter } from "@/core/generated/client/sdk";
import { SchiedsrichterPatchSchiedsrichterBody, SchiedsrichterPatchSchiedsrichterParams } from "@/core/generated/zod/inputs";
import { getSchiedsrichterById } from "@/features/schiedsrichter/queries";

import type { LaneAnswer } from "@/core/action";

const { shape } = SchiedsrichterPatchSchiedsrichterBody;
const kontakt = shape.kontakt.shape;

/**
 * An empty box is no value but a name's: the editor shows the names only once the referee gave them, and an empty
 * licence day is a licence nobody has seen.
 */
const SaveSchiedsrichter = z.object({
  id: SchiedsrichterPatchSchiedsrichterParams.shape.schiedsrichter_id,
  version: shape.version,
  changes: z
    .object({
      first_name: shape.first_name.options[0],
      last_name: shape.last_name.options[0],
      email: blankIsNull(kontakt.email),
      phone: blankIsNull(kontakt.phone),
      // „Keines“ is the empty choice, a referee of no club.
      team_id: blankIsNull(shape.team_id),
      default_payment: numberBox(shape.default_payment),
      schein_expires_on: shape.schein_expires_on,
    })
    .partial(),
  ...PAGE_HOLDER,
});

/**
 * Behind the passkey touch, since a save can hand the referee area to the address it stores; every field left alone is
 * read again and sent as stored, since the write replaces the whole record.
 */
export const saveSchiedsrichter = action({
  lane: "admin",
  passkey: true,
  dryRun: true,
  name: "saveSchiedsrichter",
  input: SaveSchiedsrichter,
  // The write nests the address under its contact, where the editor's box is the address alone.
  paths: { "kontakt.email": "changes.email" },
  examples: { "changes.first_name": COPY.shared.field.exampleFirstName, "changes.last_name": COPY.shared.field.exampleLastName },
  // The holder is the touch's to judge, and no field of the referee's body, so the run reads none.
  run: async ({ id, version, changes }, { dryRun }): Promise<LaneAnswer<number>> => {
    const read = await getSchiedsrichterById(id);
    if (read === null) return { ok: false, reason: COPY.shared.failure.stale };

    const stored = read.schiedsrichter;
    const {
      first_name: firstName,
      last_name: lastName,
      email,
      phone,
      team_id: teamId,
      default_payment: typed,
      schein_expires_on: scheinExpiresOn,
    } = changes;
    // The stored figure where the fee was left alone, never the text the editor shows it as; a club's entry holds none
    // until this save sets it.
    const payment = typed ?? stored.default_payment;
    if (payment === null) return { ok: false, faults: [fault("changes.default_payment", "required")] };
    const written = await schiedsrichterPatchSchiedsrichter(
      id,
      {
        first_name: firstName ?? stored.first_name,
        last_name: lastName ?? stored.last_name,
        team_id: teamId === undefined ? stored.team_id : teamId,
        schein_expires_on: scheinExpiresOn === undefined ? stored.schein_expires_on : scheinExpiresOn,
        kontakt: { email: email ?? stored.kontakt.email, phone: phone === undefined ? stored.kontakt.phone : phone },
        default_payment: payment,
        version,
      },
      { dry_run: dryRun },
    );
    // A passing dry run answers 204, which the client reads as no body: the version it was judged on stands, and the
    // editor's touch reads past the answer to the save.
    if (!written) return { ok: true, value: version };
    const value = written.version;
    return written.confirmation === null ? { ok: true, value } : { ok: true, value, note: ADMIN_COPY.sentTo(written.confirmation.email) };
  },
});
