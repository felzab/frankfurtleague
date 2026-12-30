import { ADMIN_COPY } from "@/core/copy/admin";
import { dayOf } from "@/core/format";

import type { Copy } from "@/core/copy";
import type { FLPatchSpielDataResponse } from "@/core/generated/client/types";

/**
 * What a fixture's save moved beyond the fixture, as its answer tells the person: other fixtures, each once and in their
 * numbers' order, a later round's occupant or a side released on the same Spieltag, and the Spieltag's last day.
 */
export function movedBy(written: FLPatchSpielDataResponse): { others: boolean; note: { note?: Copy } } {
  const others = [...new Set([...written.advanced_to, ...written.released_sides])].toSorted((first, second) => first - second);
  const spieltagEnds = dayOf(written.spieltag_ends);
  return {
    others: others.length > 0,
    note: others.length === 0 && spieltagEnds === null ? {} : { note: ADMIN_COPY.spiel.alsoMoved(others, spieltagEnds) },
  };
}
