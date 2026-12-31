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
import { releaseKader } from "@/features/teams/kaderActs";
import { ListPage } from "@/kit/ListPage";
import { OverviewCards } from "@/kit/OverviewCards";
import { PressAct } from "@/kit/PressAct";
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
    case "result_stands":
      return words[fault.reason];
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

/** The party owing first, by name: a lapsed one wherever one has lapsed, since its day is past. */
function owedOf(parties: readonly FLOverviewParty[]): { chip?: ChipProps; line: Copy } {
  const [owing] = parties.toSorted((one, other) => one.due_by.localeCompare(other.due_by));
  if (owing === undefined) return { line: WORDS.missing(COPY.spielplan.answer) };
  const asked = owing.asked_at !== null;
  const line = SERVER_COPY.saison.labelled({ record: owing.name }, asked ? COPY.shared.answerBy(dayOf(owing.due_by)) : WORDS.notAsked);
  if (owing.lapsed_on === null) return { line };
  // The silence of a party the league never asked is no lapsed answer.
  return { chip: asked ? EXPIRED_CHIP : { tone: "warn", label: COPY.template.open }, line };
}

type SpielRow = Extract<FLOverviewRow, { spiel: FLSpielJoinedAdmin }>;

function openOf(row: SpielRow): { chip?: ChipProps; line: Copy; acts?: ReactElement } {
  const { spiel } = row;
  switch (row.kind) {
    case "spielbestaetigung_due":
    case "spielbestaetigung_overdue": {
      const parties = row.parties.map((party): OpenParty => ({ id: party.spielbestaetigung_id, name: { record: party.name } }));
      const shown = owedOf(row.parties);
      const [first, ...rest] = parties;
      return first === undefined ? shown : { ...shown, acts: zusageAct([first, ...rest], spiel) };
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
    case "called_off":
      return { line: COPY.spielplan.sonderereignis.ausgefallen };
  }
}

function rowOf(row: FLOverviewRow, card: FLOverviewCardName, saison: string, bewerbungenSaison: string): CardActRowProps & { id: string } {
  switch (row.kind) {
    case "bewerbung":
      return {
        id: row.bewerbung_id,
        href: ROUTES.adminBewerbung.path(bewerbungenSaison, row.bewerbung_id),
        name: { record: row.name },
        line: WORDS.seatsConfirmed(row.seats_confirmed, row.seats_asked),
      };
    case "bewerbungsfenster_missing":
      return {
        id: row.kind,
        href: ROUTES.adminSaison.path(bewerbungenSaison),
        name: COPY.shared.saisonName(bewerbungenSaison),
        line: WORDS.missing(ADMIN_COPY.saison.bewerbungsfenster),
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
        line: ADMIN_COPY.saison.noConfirmedSignatory,
      };
    // Leading to the club's editor, which names the waiting pupils; keyed apart from the club's contact row on the same card.
    case "kader_waiting":
      return {
        id: `${row.kind}/${row.team_id}`,
        href: ROUTES.adminTeam.path(saison, row.team_id),
        name: { record: row.name },
        line: COPY.shared.line([COPY.shared.kader, COPY.shared.state.notReleased]),
        acts: (
          <PressAct
            act={{ verb: "release" }}
            run={releaseKader}
            payload={{ team_id: row.team_id, saison_id: saison }}
          />
        ),
      };
  }
  const { chip, line, acts } = openOf(row);
  const { date } = row.spiel;
  // The card `due` is about today, and a proposed date names a day of its own, beside which the match's would confuse.
  const day = card === "due" || row.kind === "vorschlag_open" || date === null ? null : { record: formatDate(dayOf(date)) };
  return {
    // A fixture stands once on a card.
    id: row.spiel.id,
    href: ROUTES.adminSpiel.path(saison, row.spiel.id),
    name: adminSpielName(row.spiel),
    chip,
    line: COPY.shared.line([day, line]),
    acts,
  };
}

/** With no season held, the season list is where the first one is created. */
export async function AdminOverview({ saison }: { saison: string | null }) {
  if (saison === null) redirect(ROUTES.adminSaisons.path());
  const read = await getSaisonOverview(saison);
  if (read === null) notFound();
  const bewerbungenSaison = read.bewerbungen_saison_id;
  return (
    <ListPage head={{ scope: "area", title: { route: "adminOverview" } }}>
      <OverviewCards
        cards={read.cards.map(({ card, rows }) => ({
          id: card,
          title: WORDS.card[card],
          // The applications' list, which the title leads to whichever season's they are.
          href: card === "bewerbungen" ? ROUTES.adminBewerbungen.path(bewerbungenSaison) : undefined,
          rows: rows.map((row) => rowOf(row, card, saison, bewerbungenSaison)),
        }))}
      />
    </ListPage>
  );
}
