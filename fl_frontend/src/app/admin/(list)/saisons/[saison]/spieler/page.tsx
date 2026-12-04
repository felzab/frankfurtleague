import { cache } from "react";
import { notFound } from "next/navigation";

import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getAdminSaisons } from "@/features/saisons/queries";
import { kaderName } from "@/features/spieler/constants";
import { getSpielerAdmin } from "@/features/spieler/queries";
import { rowState } from "@/features/spieler/rowChip";
import { filterValue } from "@/kit/filterValue";
import { ListPage } from "@/kit/ListPage";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { FLSpielerAdminRow } from "@/core/generated/client/types";
import type { Filter } from "@/kit/Filters";
import type { TableHead, TableRow } from "@/kit/Table";
import type { Metadata } from "next";

type Props = PageProps<"/admin/saisons/[saison]/spieler">;

/** The season's squad rows, `null` for a season the league does not hold. */
const read = cache(getSpielerAdmin);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { saison } = await params;
  return metadataFor(read(saison), () => pageMetadata(ROUTES.adminSpieler, ROUTES.adminSpieler.path(saison)));
}

/** What the state filter offers, each by whether a row answers it. */
const STATES = {
  active: { label: COPY.shared.state.active, holds: (row: FLSpielerAdminRow) => row.inactive_since === null },
  nominee: { label: COPY.shared.state.nominee, holds: (row: FLSpielerAdminRow) => row.inactive_since === null && row.is_nachnominiert },
  deregistered: { label: COPY.kader.deregistered, holds: (row: FLSpielerAdminRow) => row.inactive_since !== null },
};

type State = keyof typeof STATES;

const STATE_OPTIONS = (Object.keys(STATES) as State[]).map((id) => ({ id, label: STATES[id].label }));

/** One squad row, opening the player's editor in this season: the name with its chip, the club, the shirt and the Stufe. */
function rowOf(saison: string, row: FLSpielerAdminRow): TableRow {
  return {
    id: row.spieler_id,
    name: { record: kaderName(row) },
    href: ROUTES.adminSpielerRecord.path(saison, row.spieler_id),
    chip: rowState(row),
    muted: row.inactive_since !== null,
    cells: {
      team: row.team_name === null ? COPY.shared.noValue : { record: row.team_name },
      nummer: row.nummer === null ? COPY.shared.noValue : { record: row.nummer },
      stufe: row.stufe === null ? COPY.shared.noValue : { record: row.stufe },
    },
  };
}

/** The clubs the season's rows name, by name, and the filters over them with the address's values. */
function filtersOf(rows: readonly FLSpielerAdminRow[], team: string | string[] | undefined, state: State | null): readonly [Filter, Filter] {
  const teams = new Map(rows.flatMap((row) => (row.team_name === null ? [] : [[row.team_id, row.team_name] as const])));
  const options = [...teams]
    .sort(([, one], [, other]) => one.localeCompare(other, "de"))
    .map(([id, name]) => ({ id, label: { record: name } }));
  return [
    {
      name: "team",
      label: COPY.shared.facts.team,
      all: SERVER_COPY.season.filter.all,
      options,
      value: filterValue(team, options),
    },
    {
      name: "state",
      label: COPY.shared.facts.state,
      all: SERVER_COPY.season.filter.all,
      options: STATE_OPTIONS,
      value: state,
    },
  ];
}

async function readSeason(params: Props["params"], searchParams: Props["searchParams"]) {
  const { saison } = await params;
  // The season list is the frame's own read, so its state costs no request of its own.
  const [answer, { saisons }] = await Promise.all([read(saison), getAdminSaisons()]);
  if (answer === null) notFound();
  const named = await searchParams;
  const stateId = filterValue(named.state, STATE_OPTIONS);
  const [team, state] = filtersOf(answer.spieler, named.team, stateId);
  const chosen = stateId === null ? null : STATES[stateId];
  const shown = answer.spieler.filter((row) => (team.value === null || row.team_id === team.value) && (chosen === null || chosen.holds(row)));
  const closed = saisons.some((listed) => listed.id === saison && listed.status === "past");
  return { saison, closed, filters: [team, state] as const, shown };
}

const HEAD: TableHead = {
  nameLabel: COPY.shared.name,
  state: { label: COPY.shared.facts.state },
  columns: [
    { key: "team", label: COPY.shared.facts.team, hideOnPhone: true, width: "phone", cut: true },
    { key: "nummer", label: SERVER_COPY.season.column.nummer, figures: true, narrow: true, width: "count" },
    { key: "stufe", label: COPY.kader.stufe, hideOnPhone: true, width: "code" },
  ],
};

/**
 * The season's squad rows, every team's, live and ausgetragen alike: narrowed by club and state, the values in the
 * address, and by the text typed into the search field. No create: every player enters through their team's
 * registration link.
 */
export default function SpielerPage({ params, searchParams }: Props) {
  const season = readSeason(params, searchParams);
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminSpieler" } }}
      filters={season.then(({ filters }) => filters)}
      list={{
        kind: "table",
        search: { label: COPY.kader.search },
        head: HEAD,
        content: season.then(({ saison, closed, filters, shown }) => ({
          table: {
            label: ROUTES.adminSpieler.title,
            rows: shown.map((row) => rowOf(saison, row)),
            empty: {
              // A finished season registers no more players, so one holding none never had any.
              kind: filters.some((filter) => filter.value !== null) ? "filter" : closed ? "unrecorded" : "none",
              plural: ROUTES.adminSpieler.title,
              glyph: "spieler",
            } as const,
          },
        })),
      }}
    />
  );
}
