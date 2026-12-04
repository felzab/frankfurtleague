import { notFound } from "next/navigation";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getBewerbungenOfSaison } from "@/features/bewerbungen/queries";
import { STANDING_CHIP, standingChipOf, standingOf } from "@/features/bewerbungen/standing";
import { KONTAKT_SEATS } from "@/features/teams/constants";
import { filterValue } from "@/kit/filterValue";
import { ListPage } from "@/kit/ListPage";
import { NOT_SENT_CHIP, outOfPlayChip } from "@/kit/stateChips";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { Copy } from "@/core/copy";
import type { FLBewerbungListRow } from "@/core/generated/client/types";
import type { Standing } from "@/features/bewerbungen/standing";
import type { ChipProps } from "@/kit/Chip";
import type { Filter } from "@/kit/Filters";
import type { TableHead, TableRow } from "@/kit/Table";
import type { Metadata } from "next";

type Props = PageProps<"/admin/saisons/[saison]/bewerbungen">;

const WORDS = ADMIN_COPY.bewerbung;
const ALL = SERVER_COPY.season.filter.all;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { saison } = await params;
  return metadataFor(getBewerbungenOfSaison(saison), () => pageMetadata(ROUTES.adminBewerbungen, ROUTES.adminBewerbungen.path(saison)));
}

/** The table's head: a phone keeps the name and its chip. */
const HEAD: TableHead = {
  nameLabel: COPY.shared.facts.school,
  state: { label: COPY.shared.facts.state },
  columns: [
    { key: "received", label: COPY.shared.facts.received, hideOnPhone: true, width: "date" },
    { key: "seats", label: ADMIN_COPY.confirmations, hideOnPhone: true, width: "word" },
  ],
};

const STANDINGS: readonly Standing[] = ["incomplete", "complete", "accepted", "declined"];

const STATE_OPTIONS: ReadonlyArray<{ id: Standing; label: Copy }> = STANDINGS.map((id) => ({ id, label: STANDING_CHIP[id].label }));

const ORIGIN_OPTIONS = [
  { id: "new", label: ADMIN_COPY.newSchool },
  { id: "existing", label: WORDS.existingTeam },
] as const;

/**
 * The row's one chip in its standing's place: a seat never mailed first, the application going on its day unless a link
 * is sent, out of play once the season is finished; then an open Dublette.
 */
function chipOf(row: FLBewerbungListRow, past: boolean): ChipProps {
  if (row.unmailed) return past ? outOfPlayChip(NOT_SENT_CHIP) : NOT_SENT_CHIP;
  return standingChipOf(row);
}

/** One application's row, opening its review page. */
function rowOf(row: FLBewerbungListRow, saison: string, past: boolean): TableRow {
  return {
    id: row.id,
    name: { record: row.name },
    href: ROUTES.adminBewerbung.path(saison, row.id),
    chip: chipOf(row, past),
    cells: {
      received: { record: formatDate(dayOf(row.submitted_at)) },
      seats: ADMIN_COPY.seatsOf(row.seats_confirmed, KONTAKT_SEATS.length),
    },
  };
}

/**
 * The season's applications, read together, and what the address narrows them to: where an application stands has no
 * field a read could narrow on, and the Sammel-Zusage counts every row served, whatever the filters leave.
 */
async function readList(params: Props["params"], searchParams: Props["searchParams"]) {
  const { saison } = await params;
  const read = await getBewerbungenOfSaison(saison);
  if (read === null) notFound();
  const addressed = await searchParams;
  const state = filterValue(addressed.state, STATE_OPTIONS);
  const origin = filterValue(addressed.origin, ORIGIN_OPTIONS);
  const filters: Filter[] = [
    { name: "origin", label: WORDS.origin, all: ALL, options: ORIGIN_OPTIONS, value: origin },
    { name: "state", label: COPY.shared.facts.state, all: ALL, options: STATE_OPTIONS, value: state },
  ];
  const rows = read.bewerbungen.filter(
    (row) => (state === null || standingOf(row) === state) && (origin === null || row.new_school === (origin === "new")),
  );
  const canBulk = read.saison.status === "future" && read.bewerbungen.some((row) => standingOf(row) === "complete");
  return {
    filters,
    bulk: canBulk ? ROUTES.adminBewerbungenBulk.path(saison) : null,
    table: {
      label: ROUTES.adminBewerbungen.title,
      rows: rows.map((row) => rowOf(row, saison, read.saison.status === "past")),
      empty: {
        // A finished season takes no more applications, so one holding none never had any.
        kind: state !== null || origin !== null ? "filter" : read.saison.status === "past" ? "unrecorded" : "none",
        plural: ROUTES.adminBewerbungen.title,
        glyph: "bewerbungen",
      } as const,
    },
  };
}

/**
 * The season's applications as a table, a row opening the application's page, which holds its two verbs: on a desk when
 * each came in and how many seats confirmed, on a phone the name and its chip. Searched on the page, narrowed in the
 * address, and the Sammel-Zusage a link beside them while a complete, undecided application stands.
 */
export default function BewerbungenPage({ params, searchParams }: Props) {
  const list = readList(params, searchParams);
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminBewerbungen" } }}
      filters={list.then(({ filters }) => filters)}
      link={{ label: COPY.page.adminBewerbungenBulk, href: list.then(({ bulk }) => bulk) }}
      list={{
        kind: "table",
        search: { label: WORDS.search },
        head: HEAD,
        content: list.then(({ table }) => ({ table })),
      }}
    />
  );
}
