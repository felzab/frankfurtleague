import { asRefusal } from "@/core/errors";
import { byShirtNumber } from "@/features/spieler/spielerName";

// Types alone: the editor's client module reads this module's row key, and the builder is the server's.
import type { Fault, Faulted } from "@/core/action";
import type { FLAufstellungEntry, FLAufstellungFormation, FLAufstellungResponse, FLRefusedField } from "@/core/generated/client/types";

type Drafted = { readonly picked: ReadonlyArray<string>; readonly starters: ReadonlyArray<string> };

/** The editor draws no formation yet, so every save sends none and no starter holds a spot. */
export const FORMATION: FLAufstellungFormation = "ohne";

/**
 * The write takes the line-up whole, keeping an entry naming nobody only where it is sent, so the editor's half merges
 * onto the line-up as stored now, and the version the editor sends refuses one stored since.
 */
export function entriesOf(stored: Pick<FLAufstellungResponse, "spieler" | "kader" | "named">, changes: Partial<Drafted>): FLAufstellungEntry[] {
  const named = stored.spieler.flatMap(({ spieler_id, starts }) => (spieler_id === null ? [] : [{ spieler_id, starts }]));
  const picked = changes.picked ?? named.map((entry) => entry.spieler_id);
  const starters = new Set(changes.starters ?? named.filter((entry) => entry.starts).map((entry) => entry.spieler_id));
  const nummer = new Map([...stored.kader, ...stored.named].map((spieler) => [spieler.spieler_id, spieler.nummer]));
  return [
    ...[...picked]
      .map((spieler_id) => ({ spieler_id, nummer: nummer.get(spieler_id) ?? null }))
      .sort(byShirtNumber)
      .map(({ spieler_id }) => ({ spieler_id, starts: starters.has(spieler_id), slot: null })),
    ...stored.spieler.filter((entry) => entry.spieler_id === null),
  ];
}

/** The box a pupil's refusal stands on, by their id: the block's row. */
export const REFUSED_ROW = "picked.";

/**
 * `spieler_not_in_kader` names an entry by its index among those `sent`, an order the editor never showed, so each
 * fault of that kind is read back to its pupil's row.
 */
export function refusedRows(error: unknown, sent: readonly FLAufstellungEntry[]): Faulted | undefined {
  const refusal = asRefusal(error);
  if (refusal === null) return undefined;
  let rows = 0;
  const faults = refusal.refusedFields.map((refused): Fault | FLRefusedField => {
    const [list, index] = refused.path;
    const entry = refused.kind === "spieler_not_in_kader" && list === "spieler" && typeof index === "number" ? sent[index] : undefined;
    if (entry?.spieler_id == null) return refused;
    rows += 1;
    return { box: `changes.${REFUSED_ROW}${entry.spieler_id}`, kind: "spieler_not_in_kader", ctx: refused.ctx };
  });
  return rows === 0 ? undefined : { ok: false, errorCode: refusal.serverErrorCode, faults };
}
