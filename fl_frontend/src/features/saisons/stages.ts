import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate, formatPeriod } from "@/core/format";
import { takesNoErgebnis } from "@/features/spiele/spielValues";
import { byAnpfiff, spieltagNamer } from "@/features/spieltage/spieltagLabel";
import { SAISON_CHIP } from "@/kit/saisonChip";

import type { Words } from "@/core/copy";
import type { FLSaisonStagesResponse, FLSpielJoined, FLStagesSpieltag } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";
import type { Stage } from "@/kit/StageLine";

/** A stage's row, the chip its open card carries, and the matchday it is, where it is one. */
export type SaisonStage = Omit<Stage, "card"> & { chip?: ChipProps; spieltag?: FLStagesSpieltag };

/** The stages before the first matchday, in the line's order. */
export const EARLY = ["bewerbung", "teams", "spielplan", "registrierung"] as const;

/** A stage's dates, one day written once; none while they are not set. */
const periodOf = (dates: { start: string | null; end: string | null } | null): { detail?: Words } => {
  if (dates === null || dates.start === null || dates.end === null) return {};
  return { detail: { record: formatPeriod(dayOf(dates.start), dayOf(dates.end)) } };
};

/** A season's line as its read gives it; a season holding no matchday yet shows the phases its rules play. */
export function stagesOf({
  bewerbung,
  drawn_on: drawnOn,
  registrierung_ends_on: registrierungEndsOn,
  starts_at: startsAt,
  now,
  phases,
  spieltage,
}: FLSaisonStagesResponse): SaisonStage[] {
  // A stage marked now outside its own dates carries no chip, since it neither runs nor is merely planned.
  const chips = { done: SAISON_CHIP.decided, now: now?.running === true ? SAISON_CHIP.running : undefined, coming: SAISON_CHIP.planned };
  const reached = now === null || now.stage === "spieltag" ? EARLY.length : EARLY.indexOf(now.stage);
  const early = {
    bewerbung: { title: COPY.shared.bewerbung, ...periodOf(bewerbung) },
    teams: { title: COPY.page.teams },
    spielplan: { title: COPY.page.spielplan, ...periodOf({ start: drawnOn, end: drawnOn }) },
    registrierung: {
      title: COPY.page.registrierung,
      ...(registrierungEndsOn === null ? {} : { detail: COPY.shared.until(dayOf(registrierungEndsOn)) }),
    },
  };
  const nameOf = spieltagNamer(spieltage);
  const rounds = [
    ...(phases.includes("gruppenphase")
      ? [{ id: "gruppenphase", title: COPY.shared.phase.gruppenphase, detail: { record: formatDate(new Date(startsAt)) } }]
      : []),
    ...(phases.some((phase) => phase !== "gruppenphase") ? [{ id: "ko-runde", title: COPY.shared.kORunde }] : []),
  ];

  return [
    ...EARLY.map((id, place) => {
      const state = place < reached ? "done" : place === reached ? "now" : "coming";
      return { id, state, chip: chips[state], ...early[id] } as const;
    }),
    ...spieltage.map((spieltag) => ({
      id: spieltag.id,
      state: spieltag.state,
      chip: chips[spieltag.state],
      title: nameOf(spieltag),
      ...periodOf(spieltag),
      spieltag,
    })),
    ...(spieltage.length > 0 ? [] : rounds.map((round) => ({ ...round, state: now === null ? ("done" as const) : ("coming" as const) }))),
  ];
}

/**
 * The running matchday's matches, the nearest first on each side; one called off or annulled gets no result, so it
 * stands with the decided ones and never as a match still to come.
 */
export function splitByErgebnis<Spiel extends Pick<FLSpielJoined, "date" | "time" | "spiel_nr" | "ergebnis" | "sonderereignis">>(
  spiele: readonly Spiel[],
): { last: Spiel[]; next: Spiel[] } {
  const isDecided = (spiel: Spiel) => spiel.ergebnis !== null || takesNoErgebnis(spiel.sonderereignis);
  const ordered = spiele.toSorted(byAnpfiff);
  return { last: ordered.filter(isDecided).reverse(), next: ordered.filter((spiel) => !isDecided(spiel)) };
}
