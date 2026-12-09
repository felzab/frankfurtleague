import { parseDate, parseTime, toCalendarDateTime, toZoned } from "@internationalized/date";
import ical, { ICalEventStatus } from "ical-generator";

import { COPY } from "@/core/copy/shared";
import { TIME_ZONE } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { sidesOf } from "@/features/spiele/blocks";

import { servingOrigin } from "./address";

import type { FLSonderereignis, FLTeamPageResponse } from "@/core/generated/client/types";
import type { ICalEventData } from "ical-generator";

// An abandoned match and one the league declared lost took place; after every other event there is no match to turn up for.
const TOOK_PLACE: ReadonlySet<FLSonderereignis | null> = new Set([null, "abgebrochen", "spielverlust_team1", "spielverlust_team2"]);

function eventOf(spiel: FLTeamPageResponse["spiele"][number]): ICalEventData[] {
  if (spiel.date === null || spiel.time === null) return [];
  const start = toZoned(toCalendarDateTime(parseDate(spiel.date), parseTime(spiel.time)), TIME_ZONE);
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
      url: `${servingOrigin()}${ROUTES.spiel.path(spiel.saison_id, spiel.id)}`,
      ...(TOOK_PLACE.has(spiel.sonderereignis) ? {} : { status: ICalEventStatus.CANCELLED }),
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
