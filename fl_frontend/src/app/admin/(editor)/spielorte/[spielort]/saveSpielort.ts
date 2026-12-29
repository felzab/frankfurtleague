"use server";

import { z } from "zod";

import { action, blankIsNull, numberBox } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { spielortePatchSpielort } from "@/core/generated/client/sdk";
import { SpielortePatchSpielortBody, SpielortePatchSpielortParams } from "@/core/generated/zod/inputs";
import { getSpielort } from "@/features/spielorte/queries";

import { valuesOf } from "./spielortValues";

import type { LaneAnswer } from "@/core/action";

const { shape } = SpielortePatchSpielortBody;
const address = shape.address.shape;

const SaveSpielort = z.object({
  id: SpielortePatchSpielortParams.shape.spielort_id,
  version: shape.version,
  changes: z
    .object({
      name: shape.name,
      street: address.street,
      house_number: address.house_number,
      postcode: address.postcode,
      district: address.district,
      city: address.city,
      default_mietpreis: numberBox(shape.default_mietpreis),
      note: blankIsNull(shape.note),
    })
    .partial(),
});

/** Every field left alone is read again and sent as stored, since the write replaces the whole record. */
export const saveSpielort = action({
  lane: "admin",
  name: "saveSpielort",
  input: SaveSpielort,
  examples: {
    "changes.postcode": COPY.shared.address.postcodeExample,
    "changes.house_number": COPY.shared.address.houseNumberExample,
  },
  run: async ({ id, version, changes }): Promise<LaneAnswer<number>> => {
    const stored = (await getSpielort(id))?.spielort ?? null;
    if (stored === null) return { ok: false, reason: COPY.shared.failure.stale };

    const { default_mietpreis, note, ...text } = changes;
    const { name, street, house_number, postcode, district, city } = { ...valuesOf(stored), ...text };
    const written = await spielortePatchSpielort(id, {
      name,
      // The stored figure where the price was left alone, never the text the editor shows it as.
      default_mietpreis: default_mietpreis ?? stored.default_mietpreis,
      note: note === undefined ? stored.note : note,
      address: { street, house_number, postcode, district, city },
      version,
    });
    return { ok: true, value: written.version };
  },
});
