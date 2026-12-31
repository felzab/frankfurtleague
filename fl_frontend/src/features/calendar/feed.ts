import ical, { ICalEventStatus } from "ical-generator";

import { COPY } from "@/core/copy/shared";
import { kickOffOf } from "@/core/dayArithmetic";
import { dayOf, timeOf } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { takesPlace } from "@/core/sonderereignis";
import { sidesOf } from "@/features/spiele/blocks";

import { servingOrigin } from "./address";

import type { FLTeamPageResponse } from "@/core/generated/client/types";
import type { ICalEventData } from "ical-generator";

function eventOf(spiel: FLTeamPageResponse["spiele"][number]): ICalEventData[] {
  if (spiel.date === null || spiel.time === null) return [];
  const start = kickOffOf(dayOf(spiel.date), timeOf(spiel.time));
  const { team1, team2 } = sidesOf(spiel);
  return [
    {
      // The fixture's id alone, since a calendar app keeps a moved match's old date beside the new one under another.
      id: spiel.id,
      // Grows with each save of the match, since a calendar app may skip a change while it stands still.
      sequence: spiel.version,
      start: start.toDate(),
      end: start.add({ hours: 2 }).toDate(),
      summary: COPY.page.spiel(team1.name, team2.name),
      location: spiel.spielort?.maps_query,
      description: spiel.spielort?.note ?? null,
      url: `${servingOrigin()}${ROUTES.spiel.path(spiel.saison_id, spiel.id)}`,
      ...(takesPlace(spiel.sonderereignis) ? {} : { status: ICalEventStatus.CANCELLED }),
    },
  ];
}

export function calendarFeed({ team, spiele }: Pick<FLTeamPageResponse, "team" | "spiele">): string {
  return ical({
    name: `${team.name} | ${COPY.brand.name}`,
    prodId: { company: COPY.brand.name, product: COPY.page.spiele, language: "DE" },
    events: spiele.flatMap(eventOf),
  }).toString();
}
