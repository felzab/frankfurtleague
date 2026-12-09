import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getSpielplan } from "@/features/saisons/queries";
import { listedSaisonOf, resolveListedSaisonParam } from "@/features/saisons/resolvers";
import { spielRowOf } from "@/features/spiele/blocks";
import { byAnpfiff, spieltagNamer, spieltagTab } from "@/features/spieltage/spieltagLabel";
import { chosenTab } from "@/kit/filterValue";
import { Link } from "@/kit/Link";
import { ListPage } from "@/kit/ListPage";
import { SpielList } from "@/kit/SpielRow";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { SpieltageContent } from "@/kit/ListPage";
import type { Metadata } from "next";

type Props = PageProps<"/saisons/[saison]/spielplan">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(listedSaisonOf(params), (saison) =>
    pageMetadata(ROUTES.spielplan, ROUTES.spielplan.path(saison), { description: SERVER_COPY.description.spielplan(saison) }),
  );
}

async function SearchLink({ params }: Pick<Props, "params">) {
  const { saison } = await params;
  return (
    <Link
      href={ROUTES.spielSearch.path(saison)}
      placement="icon"
      icon="search"
      label={COPY.page.spielSearch}
    />
  );
}

export default function SpielplanPage({ params, searchParams }: Props) {
  return (
    <ListPage
      head={{ scope: "saison", title: { route: "spielplan" }, action: <SearchLink params={params} /> }}
      list={{ kind: "spieltage", content: readSpieltage(params, searchParams) }}
    />
  );
}

async function readSpieltage(params: Props["params"], searchParams: Props["searchParams"]): Promise<SpieltageContent> {
  const spielplan = await getSpielplan(await resolveListedSaisonParam(params));
  const spieltage = spielplan?.spieltage ?? [];
  const nameOf = spieltagNamer(spieltage);
  const opening = spieltage.find((spieltag) => spieltag.id === spielplan?.current_spieltag_id);
  return {
    tabs:
      opening === undefined
        ? null
        : {
            label: COPY.spielplan.spieltage,
            selectedKey: chosenTab(await searchParams, spieltage.map(spieltagTab), spieltagTab(opening)),
            tabs: spieltage.map((spieltag) => ({
              id: spieltagTab(spieltag),
              label: nameOf(spieltag),
              panel: (
                <SpielList
                  spiele={spieltag.spiele.toSorted(byAnpfiff).map(spielRowOf)}
                  layout="cards"
                  note={spieltag.byes.length === 0 ? undefined : COPY.spielplan.byes(spieltag.byes.map((bye) => bye.name))}
                />
              ),
            })),
          },
    empty: { kind: "none", plural: COPY.spielplan.spieltage, glyph: "spielplan" },
  };
}
