import { CONFIRMED_CHIP, RETIRED_CHIP, UNCONFIRMED_CHIP, WITHOUT_SCHEIN_CHIP } from "@/kit/stateChips";

import type { Words } from "@/core/copy";
import type { FLSchiedsrichterAdminRow } from "@/core/generated/client/types";
import type { AddressText } from "@/kit/AddressWords";
import type { ChipProps } from "@/kit/Chip";

/** A referee's name, which the reads serve as the address they were entered by until they confirm. */
export function schiedsrichterName({ name, state }: Pick<FLSchiedsrichterAdminRow, "name" | "state">): Words | AddressText {
  return state === "confirmed" ? { record: name } : { record: name, address: true };
}

/**
 * The chip after a referee's name, „Stillgelegt“ once retired, else confirmed with or without a valid licence or not
 * confirmed, an entry whose link lapsed reading unconfirmed for the hours until the hourly pass erases it.
 */
export function schiedsrichterChip(schiedsrichter: Pick<FLSchiedsrichterAdminRow, "inactive_since" | "state" | "schein_state">): ChipProps {
  if (schiedsrichter.inactive_since !== null) return RETIRED_CHIP;
  switch (schiedsrichter.state) {
    case "confirmed":
      // The licence as the backend judged it at its own date, so the list, the editor and the club's card agree.
      return schiedsrichter.schein_state === "missing" ? WITHOUT_SCHEIN_CHIP : CONFIRMED_CHIP;
    case "valid":
    case "expired":
      return UNCONFIRMED_CHIP;
  }
}
