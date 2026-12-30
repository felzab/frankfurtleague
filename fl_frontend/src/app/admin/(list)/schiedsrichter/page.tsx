import { boxRulesOf } from "@/core/action";
import { getAdminHolder } from "@/core/auth/guards";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { getSchiedsrichter } from "@/features/schiedsrichter/queries";
import { schiedsrichterChip } from "@/features/schiedsrichter/schiedsrichterChip";
import { schiedsrichterName } from "@/features/schiedsrichter/schiedsrichterName";
import { schiedsrichterTeamOptions } from "@/features/teams/options";
import { ListPage } from "@/kit/ListPage";
import { ListTable } from "@/kit/ListTable";
import { MailRow } from "@/kit/MailRow";
import { pageMetadata } from "@/shared/utils/metadata";

import { createSchiedsrichter } from "./createSchiedsrichter";
import { SchiedsrichterFields } from "./SchiedsrichterFields";

import type { FLSchiedsrichterAdminRow } from "@/core/generated/client/types";
import type { TableHead, TableRow } from "@/kit/Table";

const WORDS = ADMIN_COPY.schiedsrichter;
const OBJECT = COPY.shared.schiedsrichter;

export const metadata = pageMetadata(ROUTES.adminSchiedsrichter);

function rowOf(schiedsrichter: FLSchiedsrichterAdminRow): TableRow {
  return {
    id: schiedsrichter.id,
    name: schiedsrichterName(schiedsrichter),
    href: ROUTES.adminSchiedsrichterRecord.path(schiedsrichter.id),
    chip: schiedsrichterChip(schiedsrichter),
    muted: schiedsrichter.inactive_since !== null,
    cells: {
      email: { record: schiedsrichter.kontakt.email },
      phone: schiedsrichter.kontakt.phone === null ? COPY.shared.noValue : { record: schiedsrichter.kontakt.phone },
    },
  };
}

const HEAD: TableHead = {
  nameLabel: COPY.shared.name,
  state: { label: COPY.shared.facts.state },
  columns: [
    { key: "email", label: COPY.shared.emailAddress, hideOnPhone: true, width: "line", cut: true },
    { key: "phone", label: COPY.shared.facts.phone, hideOnPhone: true, width: "phone" },
  ],
};

/** Retired included: the list is the one way into a retired referee's page, whose danger box brings them back. */
export default async function SchiedsrichterPage() {
  const [holder, { schiedsrichter, teams }] = await Promise.all([getAdminHolder(), getSchiedsrichter()]);
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminSchiedsrichter" } }}
      search={{ label: WORDS.search }}
      create={{
        title: COPY.shared.withObject(OBJECT, "create"),
        act: { verb: "create", object: OBJECT },
        run: createSchiedsrichter,
        rules: boxRulesOf(createSchiedsrichter),
        touch: { holder },
        children: <SchiedsrichterFields teams={schiedsrichterTeamOptions(teams)} />,
        mail: (
          <MailRow
            kind="schiedsrichter_confirmation"
            case="default"
          />
        ),
      }}>
      <ListTable
        table={{
          ...HEAD,
          label: ROUTES.adminSchiedsrichter.title,
          rows: schiedsrichter.map(rowOf),
          empty: { kind: "none", plural: ROUTES.adminSchiedsrichter.title, glyph: "schiedsrichter" },
        }}
      />
    </ListPage>
  );
}
