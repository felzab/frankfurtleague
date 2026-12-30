import type { FLSpielort } from "@/core/generated/client/types";

/** Each box's text, which the save reads back as the write's own types. */
export type SpielortValues = {
  name: string;
  street: string;
  house_number: string;
  postcode: string;
  district: string;
  city: string;
  default_mietpreis: string;
  note: string;
};

export function valuesOf(spielort: FLSpielort): SpielortValues {
  const { address } = spielort;
  return {
    name: spielort.name,
    street: address.street,
    house_number: address.house_number,
    postcode: address.postcode,
    district: address.district,
    city: address.city,
    default_mietpreis: String(spielort.default_mietpreis),
    note: spielort.note ?? "",
  };
}
