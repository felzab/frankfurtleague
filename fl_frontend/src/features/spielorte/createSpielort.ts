"use server";

import { z } from "zod";

import { action, blankIsNull, numberBox } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { spielortePostSpielort } from "@/core/generated/client/sdk";
import { SpielortePostSpielortBody } from "@/core/generated/zod/inputs";

const { shape } = SpielortePostSpielortBody;
const address = shape.address.shape;

const CreateSpielortForm = z.object({
  name: shape.name,
  street: address.street,
  house_number: address.house_number,
  postcode: address.postcode,
  district: address.district,
  city: address.city,
  default_mietpreis: numberBox(shape.default_mietpreis),
  note: blankIsNull(shape.note),
});

/** Creates a venue from the create dialog's boxes, answering its id, a name another venue holds refused on the name's box. */
export const createSpielort = action({
  lane: "admin",
  name: "createSpielort",
  input: CreateSpielortForm,
  boxes: ["name"],
  examples: {
    postcode: COPY.shared.address.postcodeExample,
    house_number: COPY.shared.address.houseNumberExample,
  },
  run: async ({ default_mietpreis, name, note, ...address }) => {
    const { id } = await spielortePostSpielort({ name, default_mietpreis, note, address });
    return { ok: true, value: id };
  },
});
