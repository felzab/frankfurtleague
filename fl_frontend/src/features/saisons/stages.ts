import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate, formatPeriod, timeOf } from "@/core/format";
import { SERVER_COPY } from "@/core/serverCopy";
import { sonderereignisChipOf } from "@/features/spiele/blocks";
import { takesNoErgebnis } from "@/features/spiele/spielValues";
import { byAnpfiff, spieltagNamer } from "@/features/spieltage/spieltagLabel";
import { SAISON_CHIP } from "@/kit/saisonChip";

import type { Words } from "@/core/copy";
import type {
  FLLandingOpeningSpiel,
  FLLandingSide,
  FLSaisonStagesResponse,
  FLSpielJoined,
  FLStagesSpieltag,
} from "@/core/generated/client/types";
import type { SaisonBody } from "@/kit/SaisonBlock";
import type { Stage } from "@/kit/StageLine";
import type { ComponentProps } from "react";

export type SaisonStage = Omit<Stage, "card"> & { spieltag?: FLStagesSpieltag };

type CountdownState = Extract<ComponentProps<typeof SaisonBody>["state"], { kind: "countdown" }>;

/** The stages before the first matchday, in the line's order. */
export const EARLY = ["bewerbung", "teams", "spielplan", "registrierung"] as const;

const periodOf = (dates: { start: string | null; end: string | null } | null): { detail?: Words } => {
  if (dates === null || dates.start === null || dates.end === null) return {};
  return { detail: { record: formatPeriod(dayOf(dates.start), dayOf(dates.end)) } };
};

const plaqueOf = (side: FLLandingSide | null) => (side === null ? null : { record: side.shorthand });

/** The instant the countdown counts to: the opening match's kick-off where it is timed, else the season's start. */
export const countdownTarget = (startsAt: string, opening: FLLandingOpeningSpiel | null): string => opening?.anpfiff_at ?? startsAt;

/** The countdown of a season still ahead, its label and its figures naming the one instant the served opening gives. */
export function countdownOf(startsAt: string, opening: FLLandingOpeningSpiel | null): CountdownState {
  return {
    kind: "countdown",
    target: countdownTarget(startsAt, opening),
    label:
      opening === null || opening.anpfiff_at === null
        ? SERVER_COPY.landing.saison.untilStart
        : SERVER_COPY.landing.saison.opening(COPY.spielplan.when(dayOf(opening.date), timeOf(opening.time))),
    ...(opening === null
      ? {}
      : {
          opening: {
            spieltag: COPY.shared.spieltag(opening.spieltag_position),
            // A timed kick-off's day stands in the label; an untimed one's label names the start, so the line names its day.
            ...(opening.anpfiff_at === null ? { when: COPY.spielplan.when(dayOf(opening.date), null) } : {}),
            team1: plaqueOf(opening.team1),
            team2: plaqueOf(opening.team2),
            ...(opening.sonderereignis === null
              ? {}
              : { sonderereignis: sonderereignisChipOf(opening.sonderereignis, opening.team1?.name ?? null, opening.team2?.name ?? null) }),
          },
        }),
  };
}

export function stagesOf({
  bewerbung,
  drawn_on: drawnOn,
  registrierung_ends_on: registrierungEndsOn,
  starts_at: startsAt,
  now,
  spieltage,
}: FLSaisonStagesResponse): SaisonStage[] {
  // A stage marked now outside its own dates says no state, since it neither runs nor is merely planned.
  const statusOf = (state: Stage["state"]) =>
    state === "done"
      ? SAISON_CHIP.decided.label
      : state === "coming"
        ? SAISON_CHIP.planned.label
        : now?.running === true
          ? SAISON_CHIP.running.label
          : undefined;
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
    { id: "gruppenphase", state: "coming", title: COPY.shared.phase.gruppenphase, detail: { record: formatDate(new Date(startsAt)) } },
    { id: "ko-runde", state: "coming", title: COPY.shared.kORunde },
  ] as const;

  return [
    ...EARLY.map((id, place) => {
      const state = place < reached ? "done" : place === reached ? "now" : "coming";
      // Once reached, the clubs play on, the Spielplan stands and a team's link takes late players, so none is over.
      const stands = state === "done" && (id === "teams" || id === "spielplan" || (id === "registrierung" && now !== null));
      return { id, state, status: stands ? undefined : statusOf(state), ...early[id] } as const;
    }),
    ...spieltage.map((spieltag) => ({
      id: spieltag.id,
      state: spieltag.state,
      status: statusOf(spieltag.state),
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
