import { notFound } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { ROUTES } from "@/core/routes";
import { acceptBewerbung } from "@/features/bewerbungen/acceptBewerbung";
import { getBewerbungenOfSaison } from "@/features/bewerbungen/queries";
import { standingOf } from "@/features/bewerbungen/standing";
import { RailCardBody } from "@/kit/StatusCard";
import { StepsPage } from "@/kit/StepsPage";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { BulkAccept } from "./BulkAccept";

import type { Metadata } from "next";

type Props = PageProps<"/admin/saisons/[saison]/bewerbungen/bulk">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { saison } = await params;
  return metadataFor(getBewerbungenOfSaison(saison), () => pageMetadata(ROUTES.adminBewerbungenBulk, ROUTES.adminBewerbungenBulk.path(saison)));
}

/** Oldest first, as the applications came in. */
async function readRun(params: Props["params"]) {
  const { saison } = await params;
  const read = await getBewerbungenOfSaison(saison);
  if (read === null) notFound();
  // An acceptance enters its club, which the write does in a planned season alone, so no card of another is offered.
  if (read.saison.status !== "future") {
    return (
      <RailCardBody
        card={{
          tone: "info",
          title: ADMIN_COPY.onlyPlanned,
          next: { label: ADMIN_COPY.bewerbung.toTeams, href: ROUTES.adminTeams.path(saison) },
        }}
        scope="area"
      />
    );
  }
  return (
    <BulkAccept
      saison={saison}
      rows={read.bewerbungen.filter((row) => standingOf(row) === "complete").toReversed()}
      gruppen={read.saison.gruppen}
      taken={read.saison.taken}
      rules={boxRulesOf(acceptBewerbung)}
    />
  );
}

export default function BulkAcceptPage({ params }: Props) {
  return (
    <StepsPage
      title={{ route: "adminBewerbungenBulk" }}
      steps={readRun(params)}
    />
  );
}
