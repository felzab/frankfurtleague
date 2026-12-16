import { COPY } from "@/core/copy/shared";
import { formatErgebnis, formatNumber, formatSigned } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getTabelle } from "@/features/saisons/queries";
import { listedSaisonOf, resolveListedSaisonParam } from "@/features/saisons/resolvers";
import { austrittChip } from "@/features/teams/team";
import { Card } from "@/kit/Card";
import { EmptyBox } from "@/kit/EmptyState";
import { ListPage } from "@/kit/ListPage";
import { TabelleTable } from "@/kit/TabelleTable";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { FLTabelleRow } from "@/core/generated/client/types";
import type { TabelleTableHead, TabelleTableProps, TabelleTableRow } from "@/kit/TabelleTable";
import type { Metadata } from "next";

type Props = PageProps<"/saisons/[saison]/tabelle">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(listedSaisonOf(params), (saison) =>
    pageMetadata(ROUTES.tabelle, ROUTES.tabelle.path(saison), { description: SERVER_COPY.description.tabelle(saison) }),
  );
}

export default function TabellePage({ params }: Props) {
  return (
    <ListPage
      head={{ scope: "saison", title: { route: "tabelle" } }}
      list={{ kind: "drawn", content: readGruppen(params) }}
    />
  );
}

const { column } = SERVER_COPY.saison;

type Columns = TabelleTableProps["columns"];

/** A phone draws the three counts as one column. */
const COUNTS: Columns = [
  { key: "siege", label: column.siege, phone: "hidden", width: "count" },
  { key: "unentschieden", label: column.unentschieden, phone: "hidden", width: "count" },
  { key: "niederlagen", label: column.niederlagen, phone: "hidden", width: "count" },
  { key: "record", label: column.record, phone: "only", width: "pair" },
];

/** A season deciding a level group match by a shoot-out, whose four counts keep their own columns on a phone too. */
const COUNTS_ELFMETERSCHIESSEN: Columns = [
  { key: "siege", label: column.siege, width: "count", outcome: "won" },
  { key: "siegeElfmeterschiessen", label: column.siegeElfmeterschiessen, width: "count", outcome: "drawn" },
  { key: "niederlagenElfmeterschiessen", label: column.niederlagenElfmeterschiessen, width: "count", outcome: "drawn" },
  { key: "niederlagen", label: column.niederlagen, width: "count", outcome: "lost" },
];

const headOf = (elfmeterschiessenInGruppenphase: boolean): TabelleTableHead => ({
  platzLabel: column.platz,
  nameLabel: column.team,
  columns: [
    { key: "spiele", label: column.spiele, width: "marked" },
    ...(elfmeterschiessenInGruppenphase ? COUNTS_ELFMETERSCHIESSEN : COUNTS),
    { key: "tore", label: COPY.shared.tore, width: "pair" },
    { key: "differenz", label: column.differenz, phone: "hidden" },
    { key: "punkte", label: column.punkte, strong: true },
  ],
});

/**
 * A club that has played no match holds no place, and the cell of the matches it played carries the mark of those that
 * ended without a result.
 */
function rowOf(saison: string, row: FLTabelleRow, qualifiers: number, rows: readonly FLTabelleRow[]): TabelleTableRow {
  const { statistik } = row;
  const played = { record: formatNumber(statistik.count_played_spiele) };
  // A club that left keeps its place but goes on to no round.
  const qualifying = row.austritt_type === null && row.platz !== null && row.platz <= qualifiers;
  // Level clubs share their place, and the bracket seeds none of them until the tie resolves.
  const level = rows.some((other) => other.id !== row.id && other.platz === row.platz);
  return {
    id: row.id,
    name: { record: row.name },
    href: ROUTES.team.path(saison, row.id),
    plaque: { record: row.shorthand },
    logo: row.logo_id,
    platz: row.platz,
    ...(qualifying ? { qualifies: level ? "level" : "settled" } : {}),
    muted: row.austritt_type !== null,
    ...(row.austritt_type === null ? {} : { chip: austrittChip(row.austritt_type) }),
    cells: {
      spiele: statistik.count_cancelled_spiele > 0 ? { value: played, cancelled: statistik.count_cancelled_spiele } : played,
      siege: { record: formatNumber(statistik.siege) },
      unentschieden: { record: formatNumber(statistik.unentschieden) },
      siegeElfmeterschiessen: { record: formatNumber(statistik.siege_elfmeterschiessen) },
      niederlagenElfmeterschiessen: { record: formatNumber(statistik.niederlagen_elfmeterschiessen) },
      niederlagen: { record: formatNumber(statistik.niederlagen) },
      record: { counts: [statistik.siege, statistik.unentschieden, statistik.niederlagen] },
      tore: { record: formatErgebnis({ team1: statistik.tore_scored, team2: statistik.tore_conceded }) },
      differenz: { record: formatSigned(statistik.tore_scored - statistik.tore_conceded) },
      punkte: { record: formatNumber(statistik.punkte) },
    },
  };
}

const EMPTY = { kind: "none", plural: COPY.page.tabelle, glyph: "tabelle" } as const;

async function readGruppen(params: Props["params"]) {
  const saison = await resolveListedSaisonParam(params);
  const tabelle = await getTabelle(saison);
  if (tabelle === null) return <EmptyBox {...EMPTY} />;
  const elfmeterschiessenInGruppenphase = tabelle.points.kind === "elfmeterschiessen";
  const gruppen = Object.entries(tabelle.gruppen).sort(([one], [other]) => one.localeCompare(other));
  if (gruppen.length === 0) return <EmptyBox {...EMPTY} />;
  return (
    <>
      {gruppen.map(([gruppe, rows]) => (
        <Card
          key={gruppe}
          title={SERVER_COPY.saison.gruppe(gruppe)}
          // One ⓘ for each group's card, each explaining how its standing is scored and the marks it draws.
          help={SERVER_COPY.saison.tabelle.help(tabelle)}>
          <TabelleTable
            {...headOf(elfmeterschiessenInGruppenphase)}
            label={SERVER_COPY.saison.gruppe(gruppe)}
            rows={rows.map((row) => rowOf(saison, row, tabelle.qualifiers_per_gruppe, rows))}
            empty={EMPTY}
          />
        </Card>
      ))}
    </>
  );
}
