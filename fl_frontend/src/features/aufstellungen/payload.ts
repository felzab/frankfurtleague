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
  const taken = new Set(stored.spieler.flatMap(({ starts, slot }) => (starts && slot !== null ? [slot] : [])));
  let next = 0;
  const spotOf = (slot: number | null) => {
    if (slot !== null) return slot;
    while (taken.has(next)) next += 1;
    taken.add(next);
    return next;
  };
  const spots: string[] = Array.from({ length: STARTERS_MAX }, () => FREE);
  const bench: string[] = [];
  const nameless: NamelessEntry[] = [];
  // The named first, so a nameless starter's spot follows how many start, never his place in the stored order, which is
  // the shirt numbers' and would say whose it is.
  const entries = [
    ...stored.spieler.filter((entry) => entry.spieler_id !== null),
    ...stored.spieler.filter((entry) => entry.spieler_id === null),
  ];
  for (const { spieler_id, starts, slot } of entries) {
    const spot = starts ? spotOf(slot) : null;
    if (spieler_id === null) nameless.push({ starts, slot: spot });
    else if (spot === null) bench.push(spieler_id);
    else spots[spot] = spieler_id;
  }
  return { drafted: { formation: stored.formation ?? FIRST_FORMATION, spots, bench: bench.sort() }, nameless };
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
 * `spieler_not_in_kader` names an entry by its index among those `sent`, an order the editor never showed, so each
 * fault of that kind is read back to its pupil's mark.
 */
export function refusedPupils(error: unknown, sent: readonly FLAufstellungEntry[]): Faulted | undefined {
  const refusal = asRefusal(error);
  if (refusal === null) return undefined;
  let pupils = 0;
  const faults = refusal.refusedFields.map((refused): Fault | FLRefusedField => {
    const [list, index] = refused.path;
    const entry = refused.kind === "spieler_not_in_kader" && list === "spieler" && typeof index === "number" ? sent[index] : undefined;
    if (entry?.spieler_id == null) return refused;
    pupils += 1;
    return { box: `changes.${REFUSED_PUPIL}${entry.spieler_id}`, kind: "spieler_not_in_kader", ctx: refused.ctx };
  });
  return pupils === 0 ? undefined : { ok: false, errorCode: refusal.serverErrorCode, faults };
}
