import { COPY } from "@/core/copy/shared";
import { FLKontaktSeat } from "@/core/generated/client/types";
import { ACTIVE_CHIP, RETIRED_CHIP } from "@/kit/stateChips";

import type { Copy } from "@/core/copy";
import type { FLAustrittType, FLTeamShorthandLength, FLTrainerAlso, FLTrikotFarbe } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";

// Keyed by every route, so a route the contract adds fails to compile until the catalogue words it.
const AUSTRITT_WORDS: Record<FLAustrittType, { readonly state: Copy; readonly shorthand: Copy }> = COPY.shared.austritt;

export function austrittState(type: FLAustrittType): Copy {
  return AUSTRITT_WORDS[type].state;
}

function austrittKuerzel(type: FLAustrittType): Copy {
  return AUSTRITT_WORDS[type].shorthand;
}

/**
 * A club's exit chip wherever a public list or its page names it: the route's two letters, which a screen reader hears
 * as the club's state, in the danger hue by either route.
 */
export function austrittChip(type: FLAustrittType): ChipProps {
  return { tone: "danger", label: austrittKuerzel(type), spoken: austrittState(type) };
}

/**
 * The chip after a club's name in the administration: „Stillgelegt“ once it left the league, else how it left the season
 * in the full word and the public chip's red, „Aktiv“ while it plays on.
 */
export function adminTeamChip(retiredSince: string | null, austritt: FLAustrittType | null): ChipProps {
  if (retiredSince !== null) return RETIRED_CHIP;
  return austritt === null ? ACTIVE_CHIP : { tone: "danger", label: austrittState(austritt) };
}

/**
 * A client control cannot import the generated module that holds the pattern, so a control's `maxLength` and the check
 * of a complete code read the length from here.
 */
export const SHORTHAND_LENGTH = 3 satisfies FLTeamShorthandLength;

export function trikotFarbeLabel(farbe: FLTrikotFarbe): Copy {
  return COPY.team.trikotFarbeName[farbe];
}

/** Every seat, in the order the backend publishes, which is every surface's: the optional Trainer last. */
export const KONTAKT_SEATS: readonly FLKontaktSeat[] = Object.values(FLKontaktSeat);

/**
 * The seat a double-seated Trainer stands at, none for an emptied one, since one person holds both and one link
 * answers both, so a second row would offer a second press for one mail.
 */
export function seatBesideTrainer({
  trainer,
  trainer_is_also: also,
}: {
  trainer: unknown;
  trainer_is_also: FLTrainerAlso | null;
}): FLTrainerAlso | null {
  return trainer === null ? null : also;
}

/** Each person's row, by the seat its writes name, and every seat they hold: a double-seated Trainer's stands at their other seat. */
export function seatRowsOf(
  kontakte: Parameters<typeof seatBesideTrainer>[0] | null,
): ReadonlyArray<{ seat: FLKontaktSeat; seats: readonly FLKontaktSeat[] }> {
  const also = kontakte === null ? null : seatBesideTrainer(kontakte);
  return KONTAKT_SEATS.filter((seat) => also === null || seat !== "trainer").map((seat) =>
    seat === also ? { seat: "trainer", seats: [seat, "trainer"] } : { seat, seats: [seat] },
  );
}
