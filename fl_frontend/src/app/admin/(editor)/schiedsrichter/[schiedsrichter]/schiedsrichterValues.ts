import { dayOf } from "@/core/format";

import type { CalendarDay } from "@/core/format";
import type { FLSchiedsrichterAdmin } from "@/core/generated/client/types";

/** Each box's text, an absent value an empty string, which the save reads back as the write's own types. */
export type SchiedsrichterValues = {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  /** The club's id, or an empty string for „Keines“. */
  team_id: string;
  default_payment: string;
  schein_expires_on: CalendarDay | null;
};

export function valuesOf(schiedsrichter: FLSchiedsrichterAdmin): SchiedsrichterValues {
  return {
    first_name: schiedsrichter.first_name ?? "",
    last_name: schiedsrichter.last_name ?? "",
    email: schiedsrichter.kontakt.email,
    phone: schiedsrichter.kontakt.phone ?? "",
    team_id: schiedsrichter.team_id ?? "",
    default_payment: schiedsrichter.default_payment === null ? "" : String(schiedsrichter.default_payment),
    schein_expires_on: dayOf(schiedsrichter.schein_expires_on),
  };
}
