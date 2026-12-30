import { COPY } from "@/core/copy/shared";
import { filterValue, TAB_PARAM } from "@/kit/filterValue";

import type { Copy } from "@/core/copy";
import type { FLSaisonPhase, FLSpielJoined } from "@/core/generated/client/types";

/**
 * What one matchday is called from its phase and its place within it, `countInPhase` numbering a knockout round spread
 * over several matchdays, which a reader has to tell apart.
 */
export function spieltagLabel({ phase, ordinal, countInPhase }: { phase: FLSaisonPhase; ordinal: number; countInPhase: number }): Copy {
  if (phase === "gruppenphase") return COPY.shared.spieltag(ordinal);

  return countInPhase > 1 ? COPY.shared.knockoutRound(COPY.shared.phase[phase], ordinal) : COPY.shared.phase[phase];
}

type Placed = { saison_phase: FLSaisonPhase; position: number };

/** Unique in a season, so the address needs no database id. */
export const spieltagTab = ({ saison_phase: phase, position }: Placed) => `${phase}-${String(position)}`;

/**
 * Each matchday's name, read over the whole list once, since `countInPhase` is knowable only once the phase has been
 * seen.
 */
export function spieltagNamer(spieltage: readonly Placed[]): (spieltag: Placed) => Copy {
  const countByPhase = new Map<FLSaisonPhase, number>();
  for (const spieltag of spieltage) {
    countByPhase.set(spieltag.saison_phase, (countByPhase.get(spieltag.saison_phase) ?? 0) + 1);
  }
  return (spieltag) =>
    spieltagLabel({ phase: spieltag.saison_phase, ordinal: spieltag.position, countInPhase: countByPhase.get(spieltag.saison_phase) ?? 1 });
}

/** The matchdays as the tabs above their matches. */
export function spieltagTabs(spieltage: readonly Placed[]) {
  const nameOf = spieltagNamer(spieltage);
  return spieltage.map((spieltag) => ({ id: spieltagTab(spieltag), label: nameOf(spieltag) }));
}

/**
 * The matchday a page of tabs shows, the address's or else the one to be played, none while the season has none: chosen
 * on the server, so a tab pressed before the page hydrates opens on the matchday it named.
 */
export function chosenSpieltag<Spieltag extends Placed & { id: string }>(
  searchParams: Readonly<Record<string, string | string[] | undefined>>,
  spieltage: readonly Spieltag[],
  current: string | null | undefined,
): Spieltag | undefined {
  const opening = spieltage.find(({ id }) => id === current);
  if (opening === undefined) return undefined;
  const named = filterValue(
    searchParams[TAB_PARAM],
    spieltage.map((spieltag) => ({ id: spieltagTab(spieltag) })),
  );
  return spieltage.find((spieltag) => spieltagTab(spieltag) === named) ?? opening;
}

/** A stored day or time before a later one, and a missing one after both: an ISO day or time sorts as its text. */
function earlierStored(one: string | null, other: string | null): number {
  if (one === other) return 0;
  if (one === null) return 1;
  if (other === null) return -1;
  return one < other ? -1 : 1;
}

/**
 * A matchday's matches as a visitor reads them, by when they kick off, an untimed match after its day's timed ones, an
 * undated one last, and the fixture number breaking a tie.
 */
export function byAnpfiff(
  one: Pick<FLSpielJoined, "date" | "time" | "spiel_nr">,
  other: Pick<FLSpielJoined, "date" | "time" | "spiel_nr">,
): number {
  return earlierStored(one.date, other.date) || earlierStored(one.time, other.time) || one.spiel_nr - other.spiel_nr;
}
