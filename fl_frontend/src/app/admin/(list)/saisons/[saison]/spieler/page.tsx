import { notFound } from "next/navigation";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getAdminSaisons } from "@/features/saisons/queries";
import { arePeopleDeleted } from "@/features/saisons/resolvers";
import { getSpielerAdmin } from "@/features/spieler/queries";
import { rowNote, rowState } from "@/features/spieler/rowChip";
import { personName } from "@/features/spieler/spielerName";
import { filterValue } from "@/kit/filterValue";
import { ListPage } from "@/kit/ListPage";
import { ListTable } from "@/kit/ListTable";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { FLSpielerAdminRow } from "@/core/generated/client/types";
import type { Filter } from "@/kit/Filters";
import type { TableHead, TableRow } from "@/kit/Table";
import type { Metadata } from "next";

type Props = PageProps<"/admin/saisons/[saison]/spieler">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { saison } = await params;
  return metadataFor(getSpielerAdmin(saison), () => pageMetadata(ROUTES.adminSpieler, ROUTES.adminSpieler.path(saison)));
}

const STATES = {
  active: { label: COPY.shared.state.active, holds: (row: FLSpielerAdminRow) => row.inactive_since === null },
  nominee: { label: COPY.shared.state.nominee, holds: (row: FLSpielerAdminRow) => row.inactive_since === null && row.is_nachnominiert },
  unreleased: {
    label: COPY.shared.state.notReleased,
    holds: (row: FLSpielerAdminRow) => row.inactive_since === null && row.released_on === null,
  },
  // Both read before a squad is posted on Instagram.
  unnamedOnInstagram: {
    label: ADMIN_COPY.spieler.unnamedOnInstagram,
    holds: (row: FLSpielerAdminRow) => row.inactive_since === null && !row.instagram_name,
  },
  unpicturedOnInstagram: {
    label: ADMIN_COPY.spieler.unpicturedOnInstagram,
    holds: (row: FLSpielerAdminRow) => row.inactive_since === null && !row.instagram_media,
  },
  deregistered: { label: COPY.kader.deregistered, holds: (row: FLSpielerAdminRow) => row.inactive_since !== null },
};

type State = keyof typeof STATES;

const STATE_OPTIONS = (Object.keys(STATES) as State[]).map((id) => ({ id, label: STATES[id].label }));

function rowOf(saison: string, row: FLSpielerAdminRow): TableRow {
  return {
    id: row.spieler_id,
    name: { record: personName(row) },
    href: ROUTES.adminSpielerRecord.path(saison, row.spieler_id),
    chip: rowState(row),
    line: rowNote(row),
    muted: row.inactive_since !== null,
    cells: {
      team: row.team_name === null ? COPY.shared.noValue : { record: row.team_name },
      nummer: row.nummer === null ? COPY.shared.noValue : { record: row.nummer },
      stufe: row.stufe === null ? COPY.shared.noValue : { record: row.stufe },
    },
  };
}

function filtersOf(rows: readonly FLSpielerAdminRow[], team: string | string[] | undefined, state: State | null): readonly [Filter, Filter] {
  const teams = new Map(rows.flatMap((row) => (row.team_name === null ? [] : [[row.team_id, row.team_name] as const])));
  const options = [...teams]
    .sort(([, one], [, other]) => one.localeCompare(other, "de"))
    .map(([id, name]) => ({ id, label: { record: name } }));
  return [
    {
      name: "team",
      label: COPY.shared.facts.team,
      all: SERVER_COPY.saison.filter.all,
      options,
      value: filterValue(team, options),
    },
    {
      name: "state",
      label: COPY.shared.facts.state,
      all: SERVER_COPY.saison.filter.all,
      options: STATE_OPTIONS,
      value: state,
    },
  ];
}

const HEAD: TableHead = {
  nameLabel: COPY.shared.name,
  state: { label: COPY.shared.facts.state },
  columns: [
    { key: "team", label: COPY.shared.facts.team, hideOnPhone: true, width: "phone", cut: true },
    { key: "nummer", label: SERVER_COPY.saison.column.nummer, figures: true, narrow: true, width: "count" },
    { key: "stufe", label: COPY.kader.stufe, hideOnPhone: true, width: "code" },
  ],
};

/** No create, since every player enters through their team's registration link. */
export default async function SpielerPage({ params, searchParams }: Props) {
  const { saison } = await params;
  // The season list is the frame's own read, so its state costs no request of its own.
  const [answer, { saisons }] = await Promise.all([getSpielerAdmin(saison), getAdminSaisons()]);
  if (answer === null) notFound();
  const named = await searchParams;
  const stateId = filterValue(named.state, STATE_OPTIONS);
  const [team, state] = filtersOf(answer.spieler, named.team, stateId);
  const chosen = stateId === null ? null : STATES[stateId];
  const shown = answer.spieler.filter((row) => (team.value === null || row.team_id === team.value) && (chosen === null || chosen.holds(row)));
  const closed = saisons.some((listed) => listed.id === saison && listed.status === "past");
  // A finished season registers no more players, so one holding none never had any.
  const empty = closed ? "unrecorded" : "none";
  const unfiltered = (await arePeopleDeleted(saison)) ? "deleted" : empty;
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminSpieler" } }}
      search={{ label: COPY.kader.search }}
      filters={[team, state]}>
      <ListTable
        table={{
          ...HEAD,
          label: ROUTES.adminSpieler.title,
          rows: shown.map((row) => rowOf(saison, row)),
          empty: {
            kind: team.value !== null || stateId !== null ? "filter" : unfiltered,
            plural: ROUTES.adminSpieler.title,
            glyph: "spieler",
          },
        }}
      />
    </ListPage>
  );
}
