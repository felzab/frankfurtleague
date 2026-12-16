import { notFound, redirect } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate, timeOf } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getSaisonOverview } from "@/features/saisons/queries";
import { vorschlagActs, zusageAct } from "@/features/spielbestaetigungen/answerActs";
import { adminSpielName } from "@/features/spiele/blocks";
import { saveSpiel } from "@/features/spiele/saveSpiel";
import { KONTAKT_SEATS } from "@/features/teams/team";
import { ListPage } from "@/kit/ListPage";
import { DECLINED_CHIP, EXPIRED_CHIP } from "@/kit/stateChips";

import { AppointmentDialog } from "./AppointmentDialog";

import type { Copy, Words } from "@/core/copy";
import type { FLOverviewCardName, FLOverviewFault, FLOverviewParty, FLOverviewRow, FLSpielJoinedAdmin } from "@/core/generated/client/types";
import type { OpenParty } from "@/features/spielbestaetigungen/ZusageDialog";
import type { CardActRowProps } from "@/kit/Card";
import type { ChipProps } from "@/kit/Chip";
import type { ReactElement } from "react";

const WORDS = SERVER_COPY.overview;

/** A club of the fixture by its id, `null` where the fixture no longer fields it. */
function teamOf(spiel: FLSpielJoinedAdmin, teamId: string): Words | null {
  const side = [spiel.team1, spiel.team2].find((team) => team?.team_id === teamId);
  return side === undefined || side === null ? null : { record: side.name };
}

const appointmentOf = (date: string | null, time: string | null) => ({ day: dayOf(date), time: timeOf(time) });

const BOOKED = { spielort: COPY.spielplan.fact.spielort, schiedsrichter: COPY.shared.schiedsrichter } as const;

function faultLine(fault: FLOverviewFault): Copy {
  const words = WORDS.fault;
  switch (fault.reason) {
    case "gruppe_too_small":
    case "tie_unresolved":
      return words[fault.reason](fault.gruppe, fault.platz);
    case "wiring":
      return words.wiring;
    case "departed_occupant":
      return words.departed_occupant(
        { record: fault.team_name },
        COPY.shared.austrittSince(COPY.shared.austritt[fault.austritt_type].state, dayOf(fault.exited_since)),
      );
    case "fielded_twice":
      return words.fielded_twice({ record: fault.team_name });
    case "retired_booking":
      return words.retired_booking(BOOKED[fault.booking]);
    case "double_booked":
      return words.double_booked[fault.booking];
  }
}

/** The party whose answer is due first, whom the row names. */
const firstOwing = (parties: readonly FLOverviewParty[]): FLOverviewParty | undefined =>
  parties.toSorted((one, other) => one.due_by.localeCompare(other.due_by))[0];

/** A party by name, worded as the match editor words its row, so that both pages say the same of one fixture. */
function dueLine(owing: FLOverviewParty | undefined): Copy {
  if (owing === undefined) return WORDS.missing(COPY.spielplan.answer);
  return SERVER_COPY.saison.labelled(
    { record: owing.name },
    owing.asked_at === null ? SERVER_COPY.overview.notAsked : COPY.shared.answerBy(dayOf(owing.due_by)),
  );
}

type SpielRow = Exclude<FLOverviewRow, { kind: "bewerbung" | "spielplan_missing" | "gruppe_short" | "kontakt_missing" }>;

function openOf(row: SpielRow): { chip?: ChipProps; line: Copy; acts?: ReactElement } {
  const { spiel } = row;
  switch (row.kind) {
    case "spielbestaetigung_due":
    case "spielbestaetigung_overdue": {
      const parties = row.parties.map((party): OpenParty => ({ id: party.spielbestaetigung_id, name: { record: party.name } }));
      // Once an answer has lapsed, the row names whose, since the others may still answer.
      const lapsed = firstOwing(row.parties.filter(({ lapsed_on }) => lapsed_on !== null));
      const shown = lapsed === undefined ? { line: dueLine(firstOwing(row.parties)) } : { chip: EXPIRED_CHIP, line: dueLine(lapsed) };
      const [first, ...rest] = parties;
      return first === undefined ? shown : { ...shown, acts: zusageAct([first, ...rest]) };
    }
    case "vorschlag_open": {
      const team = teamOf(spiel, row.team_id);
      const proposed = appointmentOf(row.vorschlag.date, row.vorschlag.time);
      return {
        chip: DECLINED_CHIP,
        line: WORDS.vorschlag(COPY.spielplan.when(proposed.day, proposed.time), team),
        acts: vorschlagActs(row.spielbestaetigung_id, spiel, row),
      };
    }
    case "spielbericht_open":
      return { line: WORDS.spielbericht[row.state] };
    case "bracket_fault":
      return { line: faultLine(row.fault) };
    case "appointment_missing":
      return {
        line: WORDS.missing(COPY.spielplan.appointment),
        acts: (
          <AppointmentDialog
            spiel={spiel.id}
            version={spiel.version}
            date={dayOf(spiel.date)}
            time={timeOf(spiel.time)}
            rules={boxRulesOf(saveSpiel)}
          />
        ),
      };
    case "aufstellung_missing":
      return { line: WORDS.missing(SERVER_COPY.saison.spiel.aufstellung) };
    case "ergebnis_missing":
      return { line: WORDS.missing(COPY.spielplan.ergebnis) };
    case "spielort_missing":
      return { line: WORDS.missing(COPY.spielplan.fact.spielort) };
    case "schiedsrichter_missing":
      return { line: WORDS.missing(COPY.shared.schiedsrichter) };
    case "team_missing":
      return { line: WORDS.missing(COPY.shared.facts.team) };
  }
}

function rowOf(row: FLOverviewRow, card: FLOverviewCardName, saison: string, bewerbungenSaison: string): CardActRowProps & { id: string } {
  switch (row.kind) {
    case "bewerbung":
      return {
        id: row.bewerbung_id,
        href: ROUTES.adminBewerbung.path(bewerbungenSaison, row.bewerbung_id),
        name: { record: row.name },
        line: WORDS.seatsConfirmed(row.seats_confirmed, KONTAKT_SEATS.length),
      };
    // Its clubs, among which „Team eintragen“ stands.
    case "gruppe_short":
      return {
        id: row.gruppe,
        href: `${ROUTES.adminTeams.path(saison)}?gruppe=${row.gruppe}`,
        name: SERVER_COPY.saison.gruppe(row.gruppe),
        line: WORDS.missing(COPY.shared.facts.team),
      };
    // The season's settings, where the draw is made.
    case "spielplan_missing":
      return {
        id: row.kind,
        href: ROUTES.adminSaison.path(saison),
        name: COPY.shared.saisonName(saison),
        line: WORDS.missing(COPY.page.spielplan),
      };
    case "kontakt_missing":
      return {
        id: row.team_id,
        href: ROUTES.adminTeam.path(saison, row.team_id),
        name: { record: row.name },
        line: WORDS.missing(ADMIN_COPY.actionLog.actor.kontaktpersonNoTeam),
      };
  }
  const { chip, line, acts } = openOf(row);
  const { date } = row.spiel;
  // A row about an answer already names a day of its own, beside which the match's would read as a second deadline.
  const day = card === "due" || row.kind === "vorschlag_open" || date === null ? null : { record: formatDate(dayOf(date)) };
  return {
    // A fixture stands once on a card.
    id: row.spiel.id,
    href: ROUTES.adminSpiel.path(saison, row.spiel.id),
    name: adminSpielName(row.spiel),
    ...(chip === undefined ? {} : { chip }),
    line: COPY.shared.line([day, line]),
    ...(acts === undefined ? {} : { acts }),
  };
}

/** With no season held, the season list is where the first one is created. */
async function readOverview(of: Promise<string | null>) {
  const saison = await of;
  if (saison === null) redirect(ROUTES.adminSaisons.path());
  const read = await getSaisonOverview(saison);
  if (read === null) notFound();
  const bewerbungenSaison = read.bewerbungen_saison_id;
  return {
    cards: read.cards.map(({ card, rows }) => ({
      id: card,
      title: WORDS.card[card],
      // The applications' list, which the title leads to whichever season's they are.
      ...(card === "bewerbungen" ? { href: ROUTES.adminBewerbungen.path(bewerbungenSaison) } : {}),
      rows: rows.map((row) => rowOf(row, card, saison, bewerbungenSaison)),
    })),
  };
}

export function AdminOverview({ saison }: { saison: Promise<string | null> }) {
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminOverview" } }}
      list={{ kind: "cards", content: readOverview(saison) }}
    />
  );
}
