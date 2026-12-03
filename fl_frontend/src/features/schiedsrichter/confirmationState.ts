import { CONFIRMED_CHIP, RETIRED_CHIP, UNCONFIRMED_CHIP } from "@/kit/stateChips";

import type { FLSchiedsrichterAdminRow } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";

/**
 * The chip after a referee's name, „Stillgelegt“ once retired, else confirmed or not, an entry whose link lapsed reading
 * unconfirmed for the hours until the hourly pass erases it.
 */
export function refereeChip(referee: Pick<FLSchiedsrichterAdminRow, "inactive_since" | "state">): ChipProps {
  if (referee.inactive_since !== null) return RETIRED_CHIP;
  switch (referee.state) {
    case "confirmed":
      return CONFIRMED_CHIP;
    case "valid":
    case "expired":
      return UNCONFIRMED_CHIP;
  }
}
