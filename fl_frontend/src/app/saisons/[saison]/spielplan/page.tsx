import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getSpielplan } from "@/features/saisons/queries";
import { listedSaisonOf, resolveListedSaisonParam } from "@/features/saisons/resolvers";
import { spielRowOf } from "@/features/spiele/blocks";
import { byAnpfiff, chosenSpieltag, spieltagTab, spieltagTabs } from "@/features/spieltage/spieltagLabel";
import { EmptyBox } from "@/kit/EmptyState";
import { Link } from "@/kit/Link";
import { ListPage } from "@/kit/ListPage";
import { SpielList } from "@/kit/SpielRow";
import { Tabs } from "@/kit/Tabs";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { Metadata } from "next";

type Props = PageProps<"/saisons/[saison]/spielplan">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(listedSaisonOf(params), (saison) =>
    pageMetadata(ROUTES.spielplan, ROUTES.spielplan.path(saison), { description: SERVER_COPY.description.spielplan(saison) }),
  );
}

export default async function SpielplanPage({ params, searchParams }: Props) {
  const saison = await resolveListedSaisonParam(params);
  const spielplan = await getSpielplan(saison);
  const spieltage = spielplan?.spieltage ?? [];
  const spieltag = chosenSpieltag(await searchParams, spieltage, spielplan?.current_spieltag_id);
  return (
    <ListPage
      head={{
        scope: "saison",
        title: { route: "spielplan" },
        action: (
          <Link
            href={ROUTES.spielSearch.path(saison)}
            placement="icon"
            icon="search"
            label={COPY.page.spielSearch}
          />
        ),
      }}>
      {spieltag === undefined ? (
        <EmptyBox
          kind="none"
          plural={COPY.spielplan.spieltage}
          glyph="spielplan"
        />
      ) : (
        <Tabs
          label={COPY.spielplan.spieltage}
          selectedKey={spieltagTab(spieltag)}
          tabs={spieltagTabs(spieltage)}>
          <SpielList
            spiele={spieltag.spiele.toSorted(byAnpfiff).map(spielRowOf)}
            layout="cards"
            note={spieltag.byes.length === 0 ? undefined : SERVER_COPY.saison.byes(spieltag.byes)}
          />
        </Tabs>
      )}
    </ListPage>
  );
}
