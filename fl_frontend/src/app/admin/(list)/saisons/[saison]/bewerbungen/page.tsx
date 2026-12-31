import { notFound } from "next/navigation";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getBewerbungenOfSaison } from "@/features/bewerbungen/queries";
import { bewerbungChipOf, STANDING_CHIP, standingOf } from "@/features/bewerbungen/standing";
import { arePeopleDeleted } from "@/features/saisons/resolvers";
import { filterValue } from "@/kit/filterValue";
import { ListPage } from "@/kit/ListPage";
import { ListTable } from "@/kit/ListTable";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { Copy } from "@/core/copy";
import type { FLBewerbungListRow } from "@/core/generated/client/types";
import type { Standing } from "@/features/bewerbungen/standing";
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

function rowOf(row: FLBewerbungListRow, saison: string, past: boolean): TableRow {
  return {
    id: row.id,
    name: { record: row.name },
    href: ROUTES.adminBewerbung.path(saison, row.id),
    chip: bewerbungChipOf(row, past),
    cells: {
      received: { record: formatDate(dayOf(row.submitted_at)) },
      seats: COPY.shared.ofTotal(row.seats_confirmed, row.seats_asked),
    },
  };
}

/**
 * Narrowed here rather than by the read, since where an application stands has no field a read could narrow on, and the
 * Sammel-Zusage counts every row served, whatever the filters leave.
 */
export default async function BewerbungenPage({ params, searchParams }: Props) {
  const { saison } = await params;
  const read = await getBewerbungenOfSaison(saison);
  if (read === null) notFound();
  const addressed = await searchParams;
  const state = filterValue(addressed.state, STATE_OPTIONS);
  const origin = filterValue(addressed.origin, ORIGIN_OPTIONS);
  const rows = read.bewerbungen.filter(
    (row) => (state === null || standingOf(row) === state) && (origin === null || row.new_school === (origin === "new")),
  );
  const canBulk = read.saison.status === "future" && read.bewerbungen.some((row) => standingOf(row) === "complete");
  // Only a planned season takes applications, so any other holding none never had any.
  const empty = read.saison.status === "future" ? "none" : "unrecorded";
  const unfiltered = (await arePeopleDeleted(saison)) ? "deleted" : empty;
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminBewerbungen" } }}
      search={{ label: WORDS.search }}
      filters={[
        { name: "origin", label: WORDS.origin, all: ALL, options: ORIGIN_OPTIONS, value: origin },
        { name: "state", label: COPY.shared.facts.state, all: ALL, options: STATE_OPTIONS, value: state },
      ]}
      link={{ label: COPY.page.adminBewerbungenBulk, href: canBulk ? ROUTES.adminBewerbungenBulk.path(saison) : null }}>
      <ListTable
        table={{
          ...HEAD,
          label: ROUTES.adminBewerbungen.title,
          rows: rows.map((row) => rowOf(row, saison, read.saison.status === "past")),
          empty: {
            kind: state !== null || origin !== null ? "filter" : unfiltered,
            plural: ROUTES.adminBewerbungen.title,
            glyph: "bewerbungen",
          },
        }}
      />
    </ListPage>
  );
}
