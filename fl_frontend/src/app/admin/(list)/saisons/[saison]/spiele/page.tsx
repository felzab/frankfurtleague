import { notFound } from "next/navigation";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayOf } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { spielRowOf } from "@/features/spiele/blocks";
import { getAdminSpielplan } from "@/features/spiele/queries";
import { chosenSpieltag, spieltagTab, spieltagTabs } from "@/features/spieltage/spieltagLabel";
import { EmptyBox } from "@/kit/EmptyState";
import { Link } from "@/kit/Link";
import { ListPage } from "@/kit/ListPage";
import { SpielList } from "@/kit/SpielRow";
import { SpieltagHead } from "@/kit/SpieltagHead";
import { Tabs } from "@/kit/Tabs";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { FLSpielJoinedAdmin } from "@/core/generated/client/types";
import type { SpielRowProps } from "@/kit/SpielRow";
import type { Metadata } from "next";

type Props = PageProps<"/admin/saisons/[saison]/spiele">;

const WORDS = ADMIN_COPY.spiel;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { saison } = await params;
  return metadataFor(getAdminSpielplan(saison), () => pageMetadata(ROUTES.adminSpiele, ROUTES.adminSpiele.path(saison)));
}

function cardOf(saison: string, spiel: FLSpielJoinedAdmin): SpielRowProps & { id: string } {
  const row = spielRowOf(spiel);
  return {
    ...row,
    when: SERVER_COPY.saison.labelled(COPY.spielplan.number(spiel.spiel_nr), row.when),
    href: ROUTES.adminSpiel.path(saison, spiel.id),
  };
}

/** Opens on the matchday the address names (`?tab=<phase>-<position>`, as the Spielplan's), else on the one to be played. */
export default async function SpielePage({ params, searchParams }: Props) {
  const { saison } = await params;
  const spielplan = await getAdminSpielplan(saison);
  if (spielplan === null) notFound();
  const { spieltage, current_spieltag_id: current } = spielplan;
  const spieltag = chosenSpieltag(await searchParams, spieltage, current);
  return (
    <ListPage head={{ scope: "area", title: { route: "adminSpiele" } }}>
      {spieltag === undefined ? (
        <EmptyBox
          kind="none"
          plural={COPY.page.spiele}
          glyph="spielplan"
        />
      ) : (
        <Tabs
          label={COPY.spielplan.spieltage}
          selectedKey={spieltagTab(spieltag)}
          tabs={spieltagTabs(spieltage)}>
          <SpieltagHead
            dates={WORDS.span(dayOf(spieltag.start), dayOf(spieltag.end))}
            act={
              // Every editor is a page of its own: the matchday's opens on its own read.
              <Link
                href={ROUTES.adminSpieltag.path(saison, spieltag.id)}
                placement="button"
                look="secondary"
                label={COPY.shared.verb.edit}
              />
            }
          />
          <SpielList
            spiele={spieltag.spiele.map((spiel) => cardOf(saison, spiel))}
            layout="cards"
          />
        </Tabs>
      )}
    </ListPage>
  );
}
