import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { DECLINED_CHIP, OBJECTED_CHIP } from "@/kit/stateChips";

import type { FLBewerbungStatus } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";

/** Where an application stands: its decision, or while it has none whether every seat has confirmed. */
export type Standing = "incomplete" | "complete" | "accepted" | "declined";

const WORDS = ADMIN_COPY.bewerbung;

export const STANDING_CHIP: Readonly<Record<Standing, ChipProps>> = {
  incomplete: { tone: "warn", label: WORDS.incomplete },
  complete: { tone: "info", label: WORDS.complete },
  accepted: { tone: "success", label: COPY.shared.toast.done.accept },
  declined: DECLINED_CHIP,
};

export const TEAM_DOUBLE: ChipProps = { tone: "warn", label: WORDS.teamDouble };

/**
 * An open Dublette's „Team doppelt“ stands ahead of its standing's, so that the administrator chooses between the two; an
 * objection's „Widersprochen“ ahead of „Unvollständig“, since that seat waits on the administrator, not on its person.
 */
export const standingChipOf = (row: {
  status: FLBewerbungStatus;
  seats_confirmed: number;
  seats_asked: number;
  duplicate: boolean;
  objected: boolean;
}): ChipProps => (row.duplicate ? TEAM_DOUBLE : row.objected ? OBJECTED_CHIP : STANDING_CHIP[standingOf(row)]);

export function standingOf({
  status,
  seats_confirmed: confirmed,
  seats_asked: asked,
}: {
  status: FLBewerbungStatus;
  seats_confirmed: number;
  seats_asked: number;
}): Standing {
  if (status === "accepted" || status === "declined") return status;
  return confirmed === asked ? "complete" : "incomplete";
}
