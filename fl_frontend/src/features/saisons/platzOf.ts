import type { FLLandingSide } from "@/core/generated/client/types";
import type { Platz } from "@/kit/Podium";

/** A podium place, `null` where nobody took it. */
export const platzOf = (side: FLLandingSide | null): Platz =>
  side === null ? null : { name: { record: side.name }, plaque: { record: side.shorthand } };
