import { boxRulesOf } from "@/core/action";
import { getAdminHolder } from "@/core/auth/guards";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { getSchiedsrichter } from "@/features/schiedsrichter/queries";
import { schiedsrichterChip, schiedsrichterName } from "@/features/schiedsrichter/schiedsrichterChip";
import { schiedsrichterTeamOptions } from "@/features/teams/options";
import { ListPage } from "@/kit/ListPage";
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
      // An unconfirmed referee's name cell is their address already, which the phone shows without this column.
      email: schiedsrichter.state === "confirmed" ? { record: schiedsrichter.kontakt.email } : COPY.shared.noValue,
      phone: schiedsrichter.kontakt.phone === null ? COPY.shared.noValue : { record: schiedsrichter.kontakt.phone },
    },
  };
}

export default function SchiedsrichterPage() {
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminSchiedsrichter" } }}
      create={Promise.all([getAdminHolder(), getSchiedsrichter()]).then(([holder, { teams }]) => ({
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
      }))}
      list={{ kind: "table", search: { label: WORDS.search }, head: HEAD, content: readSchiedsrichter() }}
    />
  );
}

const HEAD: TableHead = {
  nameLabel: COPY.shared.name,
  state: { label: COPY.shared.facts.state },
  columns: [
    { key: "email", label: COPY.shared.emailAddress, hideOnPhone: true, width: "line", cut: true },
    { key: "phone", label: COPY.shared.facts.phone, hideOnPhone: true, width: "phone" },
  ],
};

async function readSchiedsrichter() {
  // Retired included: the list is the one way into a retired referee's page, whose danger box brings them back.
  const { schiedsrichter } = await getSchiedsrichter();
  return {
    table: {
      label: ROUTES.adminSchiedsrichter.title,
      rows: schiedsrichter.map(rowOf),
      empty: { kind: "none", plural: ROUTES.adminSchiedsrichter.title, glyph: "schiedsrichter" } as const,
    },
  };
}
