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

/** A season's line as its read gives it; a season holding no matchday yet shows its two rounds. */
export function stagesOf({
  bewerbung,
  drawn_on: drawnOn,
  registrierung_ends_on: registrierungEndsOn,
  starts_at: startsAt,
  now,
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
    {
      id: "gruppenphase",
      state: "coming",
      chip: chips.coming,
      title: COPY.shared.phase.gruppenphase,
      detail: { record: formatDate(new Date(startsAt)) },
    },
    { id: "ko-runde", state: "coming", chip: chips.coming, title: COPY.shared.kORunde },
  ] as const;

  return [
    ...EARLY.map((id, place) => {
      const state = place < reached ? "done" : place === reached ? "now" : "coming";
      // Once reached, the clubs play on, the Spielplan stands and a team's link takes late players, so none is over.
      const stands = state === "done" && (id === "teams" || id === "spielplan" || (id === "registrierung" && now !== null));
      return { id, state, chip: stands ? undefined : chips[state], ...early[id] } as const;
    }),
    ...spieltage.map((spieltag) => ({
      id: spieltag.id,
      state: spieltag.state,
      chip: chips[spieltag.state],
      title: nameOf(spieltag),
      ...periodOf(spieltag),
      spieltag,
    })),
    ...(spieltage.length > 0 ? [] : rounds),
  ];
}

/**
 * The running matchday's results, the latest first, and its matches still to come, the nearest first; one that gets no
 * result stands behind the results, since it may be called off ahead of its day.
 */
export function splitByErgebnis<Spiel extends Pick<FLSpielJoined, "date" | "time" | "spiel_nr" | "ergebnis" | "sonderereignis">>(
  spiele: readonly Spiel[],
): { last: Spiel[]; next: Spiel[] } {
  const ordered = spiele.toSorted(byAnpfiff);
  const played = ordered.filter(({ ergebnis }) => ergebnis !== null);
  const open = ordered.filter(({ ergebnis }) => ergebnis === null);
  return {
    last: [...played.reverse(), ...open.filter(({ sonderereignis }) => takesNoErgebnis(sonderereignis)).reverse()],
    next: open.filter(({ sonderereignis }) => !takesNoErgebnis(sonderereignis)),
  };
}
