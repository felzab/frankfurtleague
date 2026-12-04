import type { FLSchiedsrichterAdmin } from "@/core/generated/client/types";

/** Each box's text, an absent value an empty string, which the save reads back as the write's own types. */
export type SchiedsrichterValues = {
  name: string;
  schule: string;
  email: string;
  phone: string;
  default_payment: string;
};

export function valuesOf(referee: FLSchiedsrichterAdmin): SchiedsrichterValues {
  return {
    name: referee.name,
    schule: referee.schule ?? "",
    email: referee.kontakt.email,
    phone: referee.kontakt.phone ?? "",
    default_payment: String(referee.default_payment),
  };
}
