import "server-only";

import { SAISON_CHIP } from "@/kit/saisonChip";

import type { FLSaisonAdmin } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";

/**
 * Where a season stands, read off its own facts as the landing reads them so it reads alike everywhere; which season the
 * site shows is a fact of its own, never a state word.
 */
export function saisonChipOf(saison: Pick<FLSaisonAdmin, "begun" | "decided">): ChipProps {
  if (saison.decided) return SAISON_CHIP.decided;
  return saison.begun ? SAISON_CHIP.running : SAISON_CHIP.planned;
}
