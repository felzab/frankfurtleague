import { boxRulesOf } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate, formatNumber } from "@/core/format";
import { ownKeyOf } from "@/core/ownKeyOf";
import { ROUTES } from "@/core/routes";
import { nextSaisonOf } from "@/features/saisons/nextSaison";
import { getAdminSaisons } from "@/features/saisons/queries";
import { saisonChipOf } from "@/features/saisons/saisonChipOf";
import { ListPage } from "@/kit/ListPage";
import { ListTable } from "@/kit/ListTable";
import { pageMetadata } from "@/shared/utils/metadata";

import { CreateFields } from "./CreateFields";
import { createSaison } from "./createSaison";

import type { Copy } from "@/core/copy";
import type { Code, FLSaisonAdminListed } from "@/core/generated/client/types";
import type { TableHead, TableRow } from "@/kit/Table";

const WORDS = ADMIN_COPY.saison;

export const metadata = pageMetadata(ROUTES.adminSaisons);

const countOf = (count: number) => (count === 0 ? COPY.shared.noValue : { record: formatNumber(count) });

const rowOf = (saison: FLSaisonAdminListed): TableRow => ({
  id: saison.id,
  name: COPY.shared.saisonName(saison.id),
  href: ROUTES.adminSaison.path(saison.id),
  chip: saisonChipOf(saison),
  cells: {
    start: { record: formatDate(dayOf(saison.start_date)) },
    end: { record: formatDate(dayOf(saison.end_date)) },
    teams: countOf(saison.count_teams),
    spiele: countOf(saison.count_spiele),
  },
});

/**
 * Words the refusal the read serves, never a rule of the page's own; a code the table holds no phrase for, or a planning
 * window's, which locks a draw, means a page older than the API.
 */
function lockedOf(code: Code): Copy {
  if (!ownKeyOf(WORDS.locks, code)) return WORDS.lockedOtherwise;
  const lock = WORDS.locks[code];
  return typeof lock === "function" ? WORDS.lockedOtherwise : lock;
}

const HEAD: TableHead = {
  nameLabel: COPY.shared.saison,
  state: { label: COPY.shared.facts.state },
  columns: [
    { key: "start", label: ADMIN_COPY.dates.start, narrow: true, width: "date" },
    { key: "end", label: ADMIN_COPY.dates.end, hideOnPhone: true, width: "date" },
    { key: "teams", label: COPY.page.teams, figures: true, hideOnPhone: true },
    { key: "spiele", label: COPY.page.spiele, figures: true, hideOnPhone: true },
  ],
};

export default async function SaisonsPage() {
  const { saisons, next_saison_id, refusals } = await getAdminSaisons();
  const next = COPY.shared.saisonName(next_saison_id);
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminSaisons" } }}
      create={{
        title: COPY.shared.withObject(next, "create"),
        act: { verb: "create", object: next },
        run: createSaison,
        rules: boxRulesOf(createSaison),
        // Read newest first, the order `getAdminSaisons` serves.
        children: <CreateFields next={nextSaisonOf(saisons.at(0))} />,
        locked: refusals.create === null ? undefined : lockedOf(refusals.create),
      }}>
      <ListTable
        table={{
          ...HEAD,
          label: ROUTES.adminSaisons.title,
          rows: saisons.map(rowOf),
          empty: { kind: "none", plural: ROUTES.adminSaisons.title, glyph: "saisons" },
        }}
      />
    </ListPage>
  );
}
