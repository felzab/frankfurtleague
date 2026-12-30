"use server";

import { z } from "zod";

import { action, blankIsNull, fault } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { spielerPatchSpielerSaison } from "@/core/generated/client/sdk";
import { SpielerPatchSpielerSaisonBody, SpielerPatchSpielerSaisonParams } from "@/core/generated/zod/inputs";
import { getSpielerSaison } from "@/features/spieler/queries";

import type { LaneAnswer } from "@/core/action";

const { shape } = SpielerPatchSpielerSaisonBody;

/** An empty box but the forename's is no value, and an emptied birthdate, which the write cannot take, is refused below. */
const SaveSpieler = z.object({
  id: SpielerPatchSpielerSaisonParams.shape.spieler_id,
  saison: SpielerPatchSpielerSaisonParams.shape.saison_id,
  // The sum of the person's and the row's versions as the editor read them.
  version: shape.version,
  changes: z
    .object({
      first_name: shape.first_name,
      last_name: blankIsNull(shape.last_name),
      birth_date: z.union([shape.birth_date, z.null()]),
      nummer: blankIsNull(shape.nummer),
      position: blankIsNull(shape.position),
      stufe: blankIsNull(shape.stufe),
      rolle: blankIsNull(shape.rolle),
    })
    .partial(),
});

/**
 * The write replaces the person's facts and the row's whole, in one transaction, so every field left alone is sent as
 * stored, read again here, and a person or row moved since the editor's version is refused as stale.
 */
export const saveSpieler = action({
  lane: "admin",
  name: "saveSpieler",
  input: SaveSpieler,
  examples: {
    "changes.first_name": COPY.shared.field.exampleFirstName,
    "changes.last_name": COPY.shared.field.exampleLastName,
  },
  run: async ({ id, saison, version, changes }): Promise<LaneAnswer<number>> => {
    const read = await getSpielerSaison(id, saison);
    if (read === null) return { ok: false, reason: COPY.shared.failure.stale };

    const { person, kader } = read;
    const { birth_date, ...facts } = {
      first_name: person.first_name,
      last_name: person.last_name,
      birth_date: person.birth_date,
      nummer: kader.nummer,
      position: kader.position,
      stufe: kader.stufe,
      rolle: kader.rolle,
      ...changes,
    };
    if (birth_date === null) return { ok: false, faults: [fault("changes.birth_date", "required")] };

    const written = await spielerPatchSpielerSaison(id, saison, { ...facts, birth_date, version });
    return { ok: true, value: written.version };
  },
});
