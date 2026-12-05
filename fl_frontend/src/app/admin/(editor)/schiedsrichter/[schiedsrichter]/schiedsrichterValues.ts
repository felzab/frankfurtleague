import type { FLSchiedsrichterAdmin } from "@/core/generated/client/types";

/** Each box's text, an absent value an empty string, which the save reads back as the write's own types. */
export type SchiedsrichterValues = {
  name: string;
  schule: string;
  email: string;
  phone: string;
  default_payment: string;
};

export function valuesOf(schiedsrichter: FLSchiedsrichterAdmin): SchiedsrichterValues {
  return {
    name: schiedsrichter.name,
    schule: schiedsrichter.schule ?? "",
    email: schiedsrichter.kontakt.email,
    phone: schiedsrichter.kontakt.phone ?? "",
    default_payment: String(schiedsrichter.default_payment),
  };
}
