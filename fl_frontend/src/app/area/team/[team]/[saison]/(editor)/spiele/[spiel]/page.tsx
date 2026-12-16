import { notFound } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { ContractBreakError, refusedAs } from "@/core/errors";
import { dayIn, dayOf, timeOf } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { spielTroubleOf } from "@/features/account/spielTrouble";
import { AUFSTELLUNG_CHIP } from "@/features/aufstellungen/constants";
import { getAufstellungSelf } from "@/features/aufstellungen/queries";
import { AUFSTELLUNG_WORDS, spielerOf } from "@/features/aufstellungen/spieler";
import { requireTeamSeats, teamMetadata } from "@/features/roles/personGuards";
import { sonderereignisChipOf, spielName, spieltagOf } from "@/features/spiele/blocks";
import { StatusPage } from "@/kit/StatusPage";
import { pageMetadata } from "@/shared/utils/metadata";
import { objectIdParamOf } from "@/shared/utils/routeParams";

import { saveAufstellung } from "./saveAufstellung";
import { TeamAufstellung } from "./TeamAufstellung";

import type { Copy } from "@/core/copy";
import type { Code, FLAufstellungResponse } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";
import type { Metadata } from "next";

type Props = PageProps<"/area/team/[team]/[saison]/spiele/[spiel]">;

const address = ({ team, saison, spiel }: { team: string; saison: string; spiel: string }) => ROUTES.teamAufstellung.path(team, saison, spiel);

/** The refusal of a line-up's read to a person holding no seat on the club in the fixture's own season. */
const NO_SEAT_THEN: ReadonlySet<Code> = new Set<Code>(["role_not_held"]);

/**
 * The line-up the address names for a seat at its team and season; `null`, said as not found, for a malformed match id,
 * a match not fielding the club, and one of another season, which the backend refuses where no seat stands in it.
 */
async function aufstellungAt(params: Props["params"], team: string, saison: string): Promise<FLAufstellungResponse | null> {
  const spiel = await objectIdParamOf(params, "spiel");
  if (spiel === null) return null;
  const found = await getAufstellungSelf(spiel, team).catch((error: unknown) => {
    if (refusedAs(error, NO_SEAT_THEN)) return null;
    throw error;
  });
  return found === null || found.spiel.saison_id !== saison ? null : found;
}

function titleOf({ spiel, team_id }: FLAufstellungResponse): Copy {
  const team = [spiel.team1, spiel.team2].find((side) => side?.team_id === team_id);
  if (team === undefined || team === null) throw new ContractBreakError("A line-up's read named a club its fixture does not field.");
  return ROUTES.teamAufstellung.title({ record: team.name });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return teamMetadata(
    params,
    address,
    (seat) => aufstellungAt(params, seat.team_id, seat.saison_id),
    async (found) => pageMetadata(ROUTES.teamAufstellung, address(await params), { title: titleOf(found) }),
  );
}

/** No due day or lock for a match owing no line-up, which is served no marks until the lock; due and overdue refuse nothing. */
function leadOf({ spiel, marks }: FLAufstellungResponse): Copy {
  const when = COPY.spielplan.when(dayOf(spiel.date), timeOf(spiel.time));
  const spielort = spiel.spielort === null ? null : { record: spiel.spielort.name };
  const words = COPY.aufstellung;
  const open = marks !== null && marks.phase !== "locked" ? marks : null;
  const due = open === null || open.stored ? null : dayIn(new Date(open.due_at));
  const owed = due === null ? null : open?.phase === "overdue" ? words.overdueSince(due) : words.dueBy(due);
  const until = open === null ? null : SERVER_COPY.aufstellung.changeableUntil(open.locks_at);
  return COPY.shared.line([
    spielName(spiel.team1?.name ?? null, spiel.team2?.name ?? null),
    spieltagOf(spiel, spiel),
    when,
    spielort,
    owed,
    until,
  ]);
}

function chipOf({ spiel, marks }: FLAufstellungResponse): ChipProps | undefined {
  if (spiel.sonderereignis !== null) return sonderereignisChipOf(spiel.sonderereignis, spiel.team1?.name ?? null, spiel.team2?.name ?? null);
  if (marks === null || (marks.stored && marks.phase !== "locked")) return undefined;
  return AUFSTELLUNG_CHIP[marks.phase];
}

/** What the editor still waits on: the match's day or hour, or a squad, without which a stored line-up stays readable. */
function missingOf({ spiel, kader, spieler }: FLAufstellungResponse): Copy | null {
  const day = dayOf(spiel.date);
  if (day === null) return COPY.spielplan.when(null, null);
  if (spiel.time === null) return SERVER_COPY.saison.spiel.timeOpen(COPY.spielplan.when(day, null));
  return kader.length === 0 && spieler.length === 0 ? AREA_COPY.team.noKader : null;
}

export default async function AufstellungPage({ params }: Props) {
  const [seat] = await requireTeamSeats(params, address);
  const [found, callout] = await Promise.all([aufstellungAt(params, seat.team_id, seat.saison_id), spielTroubleOf(seat)]);
  if (found === null) notFound();

  const title = titleOf(found);
  const missing = missingOf(found);
  if (missing !== null) {
    return (
      <StatusPage
        scope="area"
        title={title}
        card={{
          tone: "info",
          title: missing,
          next: { label: COPY.shared.end.toOverview, href: ROUTES.teamOverview.path(seat.team_id, seat.saison_id) },
        }}
      />
    );
  }
  const closed = found.marks?.phase === "locked" ? COPY.aufstellung.lockedLine : undefined;
  const chip = chipOf(found);
  return (
    <TeamAufstellung
      rules={boxRulesOf(saveAufstellung)}
      team={seat.team_id}
      title={title}
      {...(chip === undefined ? {} : { chip })}
      lead={leadOf(found)}
      aufstellung={{ id: found.spiel.spiel_id, version: found.version, formation: found.formation, spieler: found.spieler, last: found.last }}
      spieler={spielerOf(found)}
      words={AUFSTELLUNG_WORDS}
      callout={callout}
      // Past the lock only the league changes the line-up, so it stands read-only, the lock line saying why.
      {...(closed === undefined ? {} : { closed, readOnly: true })}
    />
  );
}
