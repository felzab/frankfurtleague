import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate, formatPeriod } from "@/core/format";
import { SERVER_COPY } from "@/core/serverCopy";
import { sonderereignisChipOf, whenOf } from "@/features/spiele/blocks";
import { takesNoErgebnis } from "@/features/spiele/spielValues";
import { byAnpfiff, spieltagNamer } from "@/features/spieltage/spieltagLabel";
import { SAISON_CHIP } from "@/kit/saisonChip";

import type { Words } from "@/core/copy";
import type { CalendarDay } from "@/core/format";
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
  const words = SERVER_COPY.landing.saison;
  const target = countdownTarget(startsAt, opening);
  if (opening === null) return { kind: "countdown", target, label: words.untilStart };
  const { team1, team2, sonderereignis } = opening;
  const isTimed = opening.anpfiff_at !== null;
  const when = whenOf(opening);
  return {
    kind: "countdown",
    target,
    label: isTimed ? words.opening(when) : words.untilStart,
    opening: {
      spieltag: COPY.shared.spieltag(opening.spieltag_position),
      // A timed kick-off's day stands in the label; an untimed one's label names the start, so the line names its day.
      when: isTimed ? undefined : when,
      team1: plaqueOf(team1),
      team2: plaqueOf(team2),
      sonderereignis: sonderereignis === null ? undefined : sonderereignisChipOf(sonderereignis, team1?.name ?? null, team2?.name ?? null),
    },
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
  const status = {
    done: SAISON_CHIP.decided.label,
    now: now?.running === true ? SAISON_CHIP.running.label : undefined,
    coming: SAISON_CHIP.planned.label,
  };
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
  // An active season whose draw was taken back is past the Spielplan's place in the line, and has none.
  const undrawn = drawnOn === null && spieltage.length === 0;
  const rounds = [
    { id: "gruppenphase", state: "coming", title: COPY.shared.phase.gruppenphase, detail: { record: formatDate(new Date(startsAt)) } },
    { id: "ko-runde", state: "coming", title: COPY.shared.kORunde },
  ] as const;

  return [
    ...EARLY.map((id, place) => {
      const state = place === reached ? "now" : place < reached && !(id === "spielplan" && undrawn) ? "done" : "coming";
      // Once reached, the clubs play on, the Spielplan stands and a team's link takes late players, so none is over.
      const stands = state === "done" && (id === "teams" || id === "spielplan" || (id === "registrierung" && now !== null));
      return { id, state, status: stands ? undefined : status[state], ...early[id] } as const;
    }),
    ...spieltage.map((spieltag) => ({
      id: spieltag.id,
      state: spieltag.state,
      status: status[spieltag.state],
      title: nameOf(spieltag),
      ...periodOf(spieltag),
      spieltag,
    })),
    ...(spieltage.length > 0 ? [] : rounds),
  ];
}

/**
 * The running matchday's results, the latest first, and its matches still to come, the nearest first; one whose day has
 * passed without a result, or that gets none, stands behind the results, since it may be called off ahead of its day.
 */
export function splitByErgebnis<Spiel extends Pick<FLSpielJoined, "date" | "time" | "spiel_nr" | "ergebnis" | "sonderereignis">>(
  spiele: readonly Spiel[],
  today: CalendarDay,
): { last: Spiel[]; next: Spiel[] } {
  const ordered = spiele.toSorted(byAnpfiff);
  const played = ordered.filter(({ ergebnis }) => ergebnis !== null);
  const open = ordered.filter(({ ergebnis }) => ergebnis === null);
  const isOver = ({ date, sonderereignis }: Spiel) => takesNoErgebnis(sonderereignis) || (date !== null && date < today);
  return {
    last: [...played.reverse(), ...open.filter(isOver).reverse()],
    next: open.filter((spiel) => !isOver(spiel)),
  };
}
