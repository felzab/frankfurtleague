import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { getReports } from "@/features/reports/queries";
import { ListPage } from "@/kit/ListPage";
import { ListTable } from "@/kit/ListTable";
import { pageMetadata } from "@/shared/utils/metadata";

import { belongsTo } from "./belongsTo";

import type { TableHead } from "@/kit/Table";

export const metadata = pageMetadata(ROUTES.adminReports);

const HEAD: TableHead = {
  nameLabel: COPY.shared.name,
  columns: [{ key: "reason", label: COPY.shared.reason, hideOnPhone: true, onLine: "value", width: "excerpt" }],
};

/** The pictures with an open report alone: the Protokoll keeps the decided ones. */
export default async function ReportsPage() {
  const { reports } = await getReports();
  return (
    <ListPage head={{ scope: "area", title: { route: "adminReports" } }}>
      <ListTable
        table={{
          ...HEAD,
          label: ROUTES.adminReports.title,
          rows: reports.map((report) => ({
            id: report.photo_id,
            name: belongsTo(report.belongs_to).name,
            href: ROUTES.adminReport.path(report.photo_id),
            cells: { reason: COPY.shared.pictureReason[report.reason] },
          })),
          empty: { kind: "clear" },
        }}
      />
    </ListPage>
  );
}
