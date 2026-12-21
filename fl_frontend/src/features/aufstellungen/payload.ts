import { asRefusal } from "@/core/errors";
import { FLAufstellungFormation } from "@/core/generated/client/types";
import { byShirtNumber } from "@/features/spieler/spielerName";
import { FREE } from "@/kit/freeSpot";

import { STARTERS_MAX } from "./constants";

// Types alone from the action's module: the editor's client module reads this module's draft and key, and the builder
// is the server's.
import type { Fault, Faulted } from "@/core/action";
import type { FLAufstellungEntry, FLAufstellungPayload, FLAufstellungResponse, FLRefusedField } from "@/core/generated/client/types";
import type { AufstellungValue, NamelessEntry } from "@/kit/Aufstellung";

/** The formation a line-up the club has not stored yet opens on, every spot free. */
const FIRST_FORMATION = FLAufstellungFormation["4-4-2"];

/** The stored line-up as the editor starts from it, which the save reads again to merge the editor's changes onto. */
export function draftOf(stored: { readonly formation: FLAufstellungFormation | null; readonly spieler: ReadonlyArray<FLAufstellungEntry> }): {
  drafted: AufstellungValue;
  nameless: NamelessEntry[];
} {
  // The named first, so a nameless starter's spot follows how many start, never his place in the stored order, which is
  // the shirt numbers' and would say whose it is.
  const entries = [...stored.spieler].sort((one, other) => Number(one.spieler_id === null) - Number(other.spieler_id === null));
  // A line-up's save stores a spot for every starter or for none, and without one each takes the next from the first.
  const starters = entries.filter((entry) => entry.starts);
  const placed = entries.map((entry) => ({ ...entry, slot: entry.starts ? (entry.slot ?? starters.indexOf(entry)) : null }));
  return {
    drafted: {
      formation: stored.formation ?? FIRST_FORMATION,
      spots: Array.from({ length: STARTERS_MAX }, (_, slot) => placed.find((entry) => entry.slot === slot)?.spieler_id ?? FREE),
      bench: placed.flatMap((entry) => (entry.slot === null ? (entry.spieler_id ?? []) : [])).sort(),
    },
    nameless: placed.filter((entry) => entry.spieler_id === null),
  };
}

/**
 * The write takes the line-up whole, keeping an entry naming nobody only where it is sent, so the editor's changes
 * merge onto the line-up as stored now, and the version the editor sends refuses one stored since.
 */
export function payloadOf(
  stored: Pick<FLAufstellungResponse, "formation" | "spieler" | "kader" | "named">,
  changes: Partial<AufstellungValue>,
  version: number | null,
): FLAufstellungPayload {
  const { drafted, nameless } = draftOf(stored);
  const { formation, spots, bench } = { ...drafted, ...changes };
  const drawn = formation !== FLAufstellungFormation.ohne;
  const nummer = new Map([...stored.kader, ...stored.named].map((spieler) => [spieler.spieler_id, spieler.nummer]));
  const named = [
    ...spots.flatMap((spieler_id, slot) => (spieler_id === FREE ? [] : [{ spieler_id, starts: true, slot: drawn ? slot : null }])),
    ...bench.map((spieler_id) => ({ spieler_id, starts: false, slot: null })),
  ];
  const spieler = [
    ...named
      .map((entry) => ({ entry, nummer: nummer.get(entry.spieler_id) ?? null }))
      .sort(byShirtNumber)
      .map(({ entry }) => entry),
    ...nameless.map(({ starts, slot }) => ({ spieler_id: null, starts, slot: drawn ? slot : null })),
  ];
  return { formation, spieler, version };
}

/** The box a pupil's refusal stands on, by their id: the pupil's mark. */
export const REFUSED_PUPIL = "spieler.";

/**
 * `spieler_not_in_kader` and `spieler_not_released` name an entry by its index among those `sent`, an order the editor
 * never showed, so each fault of either kind is read back to its pupil's mark.
 */
export function refusedPupils(error: unknown, sent: readonly FLAufstellungEntry[]): Faulted | undefined {
  const refusal = asRefusal(error);
  if (refusal === null) return undefined;
  let pupils = 0;
  const faults = refusal.refusedFields.map((refused): Fault | FLRefusedField => {
    const [list, index] = refused.path;
    const { kind, ctx } = refused;
    if (kind !== "spieler_not_in_kader" && kind !== "spieler_not_released") return refused;
    const entry = list === "spieler" && typeof index === "number" ? sent[index] : undefined;
    if (entry?.spieler_id == null) return refused;
    pupils += 1;
    return { box: `changes.${REFUSED_PUPIL}${entry.spieler_id}`, kind, ctx };
  });
  return pupils === 0 ? undefined : { ok: false, errorCode: refusal.serverErrorCode, faults };
}
