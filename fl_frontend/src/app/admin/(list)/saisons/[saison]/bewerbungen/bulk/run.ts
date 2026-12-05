import type { ActionAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { FLBewerbungGruppeOffer, FLBewerbungListRow } from "@/core/generated/client/types";

/** What a card's boxes hold once „Weiter“ took them. */
export type Draft = { gruppe: string; trikot_farbe: string; shorthand: string };

export type Outcome =
  { kind: "accepted" } | { kind: "refused"; taken: boolean; line: Copy | undefined; fieldErrors: Readonly<Record<string, Copy>> | undefined };

export type Run = {
  drafts: Readonly<Record<string, Draft>>;
  skipped: ReadonlySet<string>;
  outcomes: Readonly<Record<string, Outcome>>;
};

export const openRows = (rows: readonly FLBewerbungListRow[], { skipped, outcomes }: Run): readonly FLBewerbungListRow[] =>
  rows.filter((row) => !skipped.has(row.id) && outcomes[row.id]?.kind !== "accepted");

/** `null` where the address names no card left to enter and every open card is chosen: the run is at its check page. */
export function cardOf(rows: readonly FLBewerbungListRow[], run: Run, named: string | null): FLBewerbungListRow | null {
  return (
    rows.find((row) => row.id === named && run.outcomes[row.id]?.kind !== "accepted") ??
    openRows(rows, run).find((row) => run.drafts[row.id] === undefined) ??
    null
  );
}

/**
 * The groups as a card may offer them: each place the run's other open applications already chose is one less, so no
 * card fills a group past what the season still holds, which the write would refuse row by row.
 */
export function gruppenFor(
  gruppen: readonly FLBewerbungGruppeOffer[],
  rows: readonly FLBewerbungListRow[],
  run: Run,
  own: string,
): readonly FLBewerbungGruppeOffer[] {
  const others = openRows(rows, run).filter((row) => row.id !== own);
  return gruppen.map(({ gruppe, free }) => ({
    gruppe,
    free: free - others.filter((row) => run.drafts[row.id]?.gruppe === gruppe).length,
  }));
}

export function takenFor(taken: readonly string[], rows: readonly FLBewerbungListRow[], run: Run, own: string): readonly string[] {
  const picks = openRows(rows, run)
    .filter((row) => row.id !== own)
    .flatMap((row) => run.drafts[row.id]?.trikot_farbe || []);
  return [...taken, ...picks];
}

/**
 * A code another club took is read off the Kürzel's own fault, since a refusal naming several faults carries its first
 * one's code, whichever that is.
 */
export function outcomeOf(answer: ActionAnswer): Outcome {
  if (answer.ok) return { kind: "accepted" };
  const { kinds, reason, fieldErrors } = answer;
  return { kind: "refused", taken: kinds?.shorthand === "duplicate_key", line: reason, fieldErrors };
}
