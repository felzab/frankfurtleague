"use server";

import { z } from "zod";

import { action, numberBox } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { spielorteGetSpielorte, spielortePostSpielort } from "@/core/generated/client/sdk";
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
});

const EXAMPLES = {
  postcode: COPY.shared.address.postcodeExample,
  house_number: COPY.shared.address.houseNumberExample,
};

const post = ({ default_mietpreis, name, ...address }: z.output<typeof CreateSpielortForm>) =>
  spielortePostSpielort({ name, default_mietpreis, address });

/** Creates a venue from the create dialog's boxes, a name another venue holds refused on the name's box. */
export const createSpielort = action({
  lane: "admin",
  name: "createSpielort",
  input: CreateSpielortForm,
  boxes: ["name"],
  examples: EXAMPLES,
  run: async (created) => {
    await post(created);
    return { ok: true, value: undefined };
  },
});

/** Creates a venue as `createSpielort` does, from the match editor, answering the id and the rent it books the match at. */
export const createSpielortForSpiel = action({
  lane: "admin",
  name: "createSpielortForSpiel",
  input: CreateSpielortForm,
  boxes: ["name"],
  examples: EXAMPLES,
  run: async (created) => {
    await post(created);
    // The create answers no id, and no two venues share a name, a retired one's included.
    const { spielorte } = await spielorteGetSpielorte();
    const spielort = spielorte.find(({ name }) => name === created.name);
    // Renamed since the create, so the page read again lists it under its new name.
    if (spielort === undefined) return { ok: false, reason: COPY.shared.failure.stale };
    return { ok: true, value: { id: spielort.id, mietpreis: spielort.default_mietpreis } };
  },
});
