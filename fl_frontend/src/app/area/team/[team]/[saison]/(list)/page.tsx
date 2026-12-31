import { redirect } from "next/navigation";

import { KOSTENBEITRAG_EUROS } from "@/core/bounds";
import { now } from "@/core/clock";
import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { dayAfter } from "@/core/dayArithmetic";
import { dayIn, dayOf } from "@/core/format";
import { logRefused } from "@/core/refused";
import { rolesOf } from "@/core/roles";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { seatSpielTrouble } from "@/features/account/spielTrouble";
import { AUFSTELLUNG_CHIP } from "@/features/aufstellungen/constants";
import { requireSubjectSession, requireTeamSeats, teamMetadata } from "@/features/roles/personGuards";
import { isPastPublicSaison } from "@/features/saisons/resolvers";
import { schiedsrichterChip } from "@/features/schiedsrichter/schiedsrichterChip";
import { schiedsrichterName } from "@/features/schiedsrichter/schiedsrichterName";
import { spielName, whenOf } from "@/features/spiele/blocks";
import { personName } from "@/features/spieler/spielerName";
import { getTeamOverview } from "@/features/teams/queries";
import { Button } from "@/kit/Button";
import { actLabel } from "@/kit/dialogAct";
import { ListPage } from "@/kit/ListPage";
import { OverviewCards } from "@/kit/OverviewCards";
import { PressAct } from "@/kit/PressAct";
import { CONFIRMED_CHIP, DECLINED_CHIP, owedChip, UNCONFIRMED_CHIP } from "@/kit/stateChips";
import { StatusPage } from "@/kit/StatusPage";
import { pageMetadata } from "@/shared/utils/metadata";

import { agreeSpielbestaetigung } from "./answerSpielbestaetigung";
import { DeclineDialog } from "./DeclineDialog";
import { SchiedsrichterDialog } from "./SchiedsrichterDialog";
import { signatoryLock } from "./signatory";

import type { Copy, Words } from "@/core/copy";
import type { CalendarDay } from "@/core/format";
import type {
  FLSpielbestaetigungViewAnsetzung,
  FLTeamPanelAufstellung,
  FLTeamPanelRegistrierung,
  FLTeamPanelSchiedsrichter,
  FLTeamPanelSpielbestaetigung,
  FLTeamSeat,
} from "@/core/generated/client/types";
import type { TeamSeat } from "@/features/roles/personGuards";
import type { CardActRowProps } from "@/kit/Card";
import type { Metadata } from "next";
import type { ComponentProps } from "react";

type Props = PageProps<"/area/team/[team]/[saison]">;

type Row = CardActRowProps & { id: string };

const WORDS = SERVER_COPY.overview;
const TEAM = AREA_COPY.team;
const line = COPY.shared.line;

const TITLES = {
  spielbestaetigungen: WORDS.card.dates,
  aufstellungen: COPY.aufstellung.plural,
  registrierungen: COPY.page.registrierungen,
  schiedsrichter: COPY.shared.schiedsrichter,
  seats: COPY.team.kontakte,
} as const;

const address = ({ team, saison }: { team: string; saison: string }) => ROUTES.teamOverview.path(team, saison);

const overviewOf = (seat: TeamSeat) => getTeamOverview(seat.team_id, seat.saison_id);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const segments = await params;
  if (await isPastPublicSaison(segments.saison)) return pageMetadata(ROUTES.teamOverview, address(segments));
  return teamMetadata(params, address, overviewOf, () => pageMetadata(ROUTES.teamOverview, address(segments)));
}

const spielortOf = (ansetzung: FLSpielbestaetigungViewAnsetzung): Words | null =>
  ansetzung.spielort === null ? null : { record: ansetzung.spielort.name };

/** The other club of the fixture, whose decline proposes the date the team is asked about. */
const opponentOf = ({ ansetzung, side }: FLTeamPanelSpielbestaetigung): Words => ({
  record: side === "team1" ? ansetzung.team2_name : ansetzung.team1_name,
});

/** What an acceptance binds the club to, the sum its request's mail states, so nobody accepts a date without having seen it. */
function costsOf({ kostenanteil }: FLTeamPanelSpielbestaetigung): Copy | null {
  if (kostenanteil === null) return null;
  const { mietpreis, payment } = kostenanteil;
  return WORDS.costs(KOSTENBEITRAG_EUROS + mietpreis + (payment ?? 0), payment !== null);
}

/** Past its deadline the backend still takes an agreement, and a declined date waits on the league, so it carries no act. */
function spielbestaetigungRow(
  row: FLTeamPanelSpielbestaetigung,
  team: string,
  saison: string,
  today: CalendarDay,
  locked: Copy | undefined,
): Row {
  const { ansetzung } = row;
  const when = whenOf(ansetzung);
  const deadline = dayOf(row.deadline);
  const first = dayOf(row.spieltag_start);
  const base = {
    id: row.spielbestaetigung_id,
    href: ROUTES.teamAufstellung.path(team, saison, row.spiel_id),
    name: spielName(ansetzung.team1_name, ansetzung.team2_name),
  };
  const agree =
    locked === undefined ? (
      <PressAct
        act={{ verb: "agree" }}
        run={agreeSpielbestaetigung}
        payload={{ id: row.spielbestaetigung_id }}
      />
    ) : (
      <Button
        variant="primary"
        label={actLabel({ verb: "agree" })}
        locked={locked}
      />
    );
  switch (row.state) {
    case "valid":
    case "vorschlag": {
      const vorschlag = row.state === "vorschlag" && row.vorschlag !== null ? WORDS.vorschlag(whenOf(row.vorschlag), opponentOf(row)) : null;
      const due = deadline === today ? WORDS.answerDue : COPY.shared.answerBy(deadline);
      return {
        ...base,
        line: line([when, vorschlag ?? spielortOf(ansetzung), costsOf(row), due]),
        acts: (
          <>
            {agree}
            <DeclineDialog
              id={row.spielbestaetigung_id}
              spiel={base.name}
              earliest={first !== null && first > today ? first : today}
              latest={dayOf(row.saison_end)}
              locked={locked}
            />
          </>
        ),
      };
    }
    case "expired":
      return {
        ...base,
        chip: owedChip(WORDS.missing(COPY.spielplan.answer)),
        line: line([when, spielortOf(ansetzung), costsOf(row), TEAM.lateAgreement]),
        acts: agree,
      };
    case "declined":
      return {
        ...base,
        chip: DECLINED_CHIP,
        line: line([when, row.vorschlag === null ? null : COPY.spielplan.proposed(whenOf(row.vorschlag)), TEAM.leagueDecides]),
      };
  }
}

function aufstellungRow(row: FLTeamPanelAufstellung, team: string, saison: string): Row {
  const due = dayIn(new Date(row.marks.due_at));
  const chip = AUFSTELLUNG_CHIP[row.marks.phase];
  return {
    id: row.spiel_id,
    href: ROUTES.teamAufstellung.path(team, saison, row.spiel_id),
    name: spielName(row.ansetzung.team1_name, row.ansetzung.team2_name),
    ...(chip === undefined ? {} : { chip }),
    line: line([whenOf(row.ansetzung), row.marks.phase === "open" ? COPY.aufstellung.dueBy(due) : COPY.aufstellung.overdueSince(due)]),
  };
}

/** No row opens a page, since a registration has none of its own; the card's title links the team's list. */
function registrierungRow(row: FLTeamPanelRegistrierung): Row {
  const plays =
    row.position === null && row.stufe === null
      ? null
      : line([row.position === null ? null : { record: row.position }, row.stufe === null ? null : { record: row.stufe }]);
  return {
    id: row.registrierung_id,
    name: { record: personName(row) },
    ...(row.admissible ? {} : { chip: UNCONFIRMED_CHIP }),
    ...(plays === null ? {} : { line: plays }),
  };
}

/** The club's referees are live ones alone, so none is retired. */
const schiedsrichterRow = (row: FLTeamPanelSchiedsrichter) => ({
  id: row.schiedsrichter_id,
  name: schiedsrichterName(row),
  chip: schiedsrichterChip({ ...row, inactive_since: null }),
  ...(row.deadline === null ? {} : { line: COPY.shared.answerBy(dayOf(row.deadline)) }),
});

/**
 * From which day a pupil's entry is a Nachnominierung, while that day is still to come, judged as the backend judges an
 * entry late: on the league's calendar day, past the registration's last day.
 */
function nomineeLine(endsOn: string | null, today: CalendarDay): Words | undefined {
  const end = dayOf(endsOn);
  return end === null || today > end ? undefined : COPY.shared.nomineeFrom(dayAfter(end));
}

/** A row's seats are its key, since no seat is held twice. */
function seatRow(seat: FLTeamSeat) {
  const held = COPY.team.seatLine(seat.seats);
  return seat.name === null
    ? { id: seat.seats.join(" "), name: COPY.team.seatEmpty, chips: [], line: held, muted: true }
    : {
        id: seat.seats.join(" "),
        name: { record: seat.name },
        chips: [seat.confirmed ? CONFIRMED_CHIP : UNCONFIRMED_CHIP],
        line: held,
      };
}

async function readOverview(params: Props["params"]): Promise<ComponentProps<typeof OverviewCards>> {
  const seats = await requireTeamSeats(params, address);
  const [seat] = seats;
  const { team_id: team, saison_id: saison } = seat;
  const [read, trouble] = await Promise.all([overviewOf(seat), seatSpielTrouble(seat)]);
  const locked = signatoryLock(seats);
  // The league's calendar day, which the backend judges a deadline, a proposal's day and a late entry by.
  const today = dayIn(now());
  const nominees = nomineeLine(read.registrierung_ends_on, today);
  return {
    team: {
      logo: read.logo_id,
      plaque: { record: read.shorthand },
      name: { record: read.full_name },
    },
    cards: [
      {
        id: "spielbestaetigungen",
        title: TITLES.spielbestaetigungen,
        rows: read.spielbestaetigungen.map((row) => spielbestaetigungRow(row, team, saison, today, locked)),
      },
      { id: "aufstellungen", title: TITLES.aufstellungen, rows: read.aufstellungen.map((row) => aufstellungRow(row, team, saison)) },
      {
        id: "registrierungen",
        title: TITLES.registrierungen,
        href: ROUTES.teamRegistrierungen.path(team, saison),
        line: nominees,
        rows: read.registrierungen.map(registrierungRow),
      },
    ],
    roster: {
      title: TITLES.schiedsrichter,
      rows: read.schiedsrichter.map(schiedsrichterRow),
      act: (
        <SchiedsrichterDialog
          team={team}
          saison={saison}
        />
      ),
    },
    seats: { title: TITLES.seats, rows: read.seats.map(seatRow), foot: { title: trouble.title, text: trouble.text } },
  };
}

/** Every team page sends a past season's address here, since its seats admit nobody, so the page says why to the club's people. */
export default async function TeamOverviewPage({ params }: Props) {
  const segments = await params;
  if (await isPastPublicSaison(segments.saison)) {
    const subject = await requireSubjectSession(address(segments));
    // A seat on the club in any running season, since a past one's seats admit nobody and the team pages' own refusal
    // would send the address back here.
    if (!rolesOf(subject).roles.some((role) => role.kind === "kontakt" && role.team_id === segments.team)) {
      logRefused("/area/team/[team]/[saison]", "no_seat");
      redirect(ROUTES.area.path());
    }
    return (
      <StatusPage
        scope="area"
        title={{ route: "teamOverview" }}
        card={{
          tone: "info",
          title: SERVER_COPY.area.pastSaison(segments.saison),
          next: { label: COPY.shared.end.toOverview, href: ROUTES.area.path() },
        }}
      />
    );
  }
  return (
    <ListPage head={{ scope: "area", title: { route: "teamOverview" } }}>
      <OverviewCards {...await readOverview(params)} />
    </ListPage>
  );
}
