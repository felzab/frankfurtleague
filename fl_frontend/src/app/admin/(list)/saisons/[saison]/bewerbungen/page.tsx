import { notFound } from "next/navigation";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getBewerbungenOfSaison } from "@/features/bewerbungen/queries";
import { STANDING_CHIP, standingChipOf, standingOf } from "@/features/bewerbungen/standing";
import { KONTAKT_SEATS } from "@/features/teams/team";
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
const ALL = SERVER_COPY.saison.filter.all;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { saison } = await params;
  return metadataFor(getBewerbungenOfSaison(saison), () => pageMetadata(ROUTES.adminBewerbungen, ROUTES.adminBewerbungen.path(saison)));
}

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

const UNDELIVERABLE_CHIP: ChipProps = { tone: "danger", label: ADMIN_COPY.delivery.undeliverable };

/**
 * A seat never mailed, then one no mail reaches, come first, since the application goes on its day unless a link is sent
 * or the address corrected.
 */
function chipOf(row: FLBewerbungListRow, past: boolean): ChipProps {
  const unreached = row.unmailed ? NOT_SENT_CHIP : row.undeliverable ? UNDELIVERABLE_CHIP : null;
  if (unreached !== null) return past ? outOfPlayChip(unreached) : unreached;
  return standingChipOf(row);
}

function rowOf(row: FLBewerbungListRow, saison: string, past: boolean): TableRow {
  return {
    id: row.id,
    name: { record: row.name },
    href: ROUTES.adminBewerbung.path(saison, row.id),
    chip: chipOf(row, past),
    cells: {
      received: { record: formatDate(dayOf(row.submitted_at)) },
      seats: COPY.shared.ofTotal(row.seats_confirmed, KONTAKT_SEATS.length),
    },
  };
}

/**
 * Narrowed here rather than by the read, since where an application stands has no field a read could narrow on, and the
 * Sammel-Zusage counts every row served, whatever the filters leave.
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
