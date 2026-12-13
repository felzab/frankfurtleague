import { asRefusal } from "@/core/errors";
import { FLAufstellungFormation } from "@/core/generated/client/types";
import { byShirtNumber } from "@/features/spieler/spielerName";

import { STARTERS_MAX } from "./constants";

// Types alone from the action's module: the editor's client module reads this module's draft and key, and the builder
// is the server's.
import type { Fault, Faulted } from "@/core/action";
import type { FLAufstellungEntry, FLAufstellungPayload, FLAufstellungResponse, FLRefusedField } from "@/core/generated/client/types";

/**
 * A line-up as the editor holds it: the formation, the eleven spots by their `slot`, an empty id a free spot, and the
 * bench in one sorted order, since the editor compares arrays place by place.
 */
export type Drafted = {
  readonly formation: FLAufstellungFormation;
  readonly startelf: ReadonlyArray<string>;
  readonly bank: ReadonlyArray<string>;
};

/** A free spot of `Drafted.startelf`, which the save's input takes beside a pupil's id. */
export const FREE = "";

/** An entry of the stored line-up naming nobody, read-only: whether they started, and the spot they hold if they did. */
export type Nameless = { readonly starts: boolean; readonly slot: number | null };

/** The formation a line-up the club has not stored yet opens on, every spot free. */
const FIRST_FORMATION = FLAufstellungFormation["4-4-2"];

/**
 * The stored line-up as the editor starts from it, which the save reads again to merge the editor's changes onto. Every
 * starter holds a spot under every formation, so a switch to „Ohne Formation“ and back restores the shape: a starter
 * the store keeps no spot for, as under „Ohne Formation“, takes the first one free in stored order, a nameless one too.
 */
export function draftOf(stored: { readonly formation: FLAufstellungFormation | null; readonly spieler: ReadonlyArray<FLAufstellungEntry> }): {
  drafted: Drafted;
  nameless: Nameless[];
} {
  const taken = new Set(stored.spieler.flatMap(({ starts, slot }) => (starts && slot !== null ? [slot] : [])));
  let next = 0;
  const spotOf = (slot: number | null) => {
    if (slot !== null) return slot;
    while (taken.has(next)) next += 1;
    taken.add(next);
    return next;
  };
  const startelf: string[] = Array.from({ length: STARTERS_MAX }, () => FREE);
  const bank: string[] = [];
  const nameless: Nameless[] = [];
  for (const { spieler_id, starts, slot } of stored.spieler) {
    const spot = starts ? spotOf(slot) : null;
    if (spieler_id === null) nameless.push({ starts, slot: spot });
    else if (spot === null) bank.push(spieler_id);
    else startelf[spot] = spieler_id;
  }
  return { drafted: { formation: stored.formation ?? FIRST_FORMATION, startelf, bank: bank.sort() }, nameless };
}

/**
 * The write takes the line-up whole, keeping an entry naming nobody only where it is sent, so the editor's changes
 * merge onto the line-up as stored now, and the version the editor sends refuses one stored since. A starter holds his
 * spot under a formation and none under „Ohne Formation“, a nameless one alike.
 */
export function payloadOf(
  stored: Pick<FLAufstellungResponse, "formation" | "spieler" | "kader" | "named">,
  changes: Partial<Drafted>,
  version: number | null,
): FLAufstellungPayload {
  const { drafted, nameless } = draftOf(stored);
  const { formation, startelf, bank } = { ...drafted, ...changes };
  const drawn = formation !== FLAufstellungFormation.ohne;
  const nummer = new Map([...stored.kader, ...stored.named].map((spieler) => [spieler.spieler_id, spieler.nummer]));
  const named = [
    ...startelf.flatMap((spieler_id, slot) => (spieler_id === FREE ? [] : [{ spieler_id, starts: true, slot: drawn ? slot : null }])),
    ...bank.map((spieler_id) => ({ spieler_id, starts: false, slot: null })),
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
