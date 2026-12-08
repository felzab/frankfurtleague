import { notFound } from "next/navigation";

import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getSpielplan } from "@/features/saisons/queries";
import { publicSaisonOf, resolvePublicSaisonParam } from "@/features/saisons/resolvers";
import { spielRowOf } from "@/features/spiele/blocks";
import { byAnpfiff, spieltagNamer } from "@/features/spieltage/spieltagLabel";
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
  return metadataFor(publicSaisonOf(params), (saison) =>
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
  const spielplan = await getSpielplan(await resolvePublicSaisonParam(params));
  if (spielplan === null) notFound();
  const { spieltage, current_spieltag_id: current } = spielplan;
  const nameOf = spieltagNamer(spieltage);
  // The address names a matchday by its stored phase and position, unique together in a season, so it reads
  // without a database id.
  const keyOf = (spieltag: (typeof spieltage)[number]) => `${spieltag.saison_phase}-${String(spieltag.position)}`;
  const opening = spieltage.find((spieltag) => spieltag.id === current);
  return {
    tabs:
      opening === undefined
        ? null
        : {
            label: COPY.spielplan.spieltage,
            selectedKey: chosenTab(await searchParams, spieltage.map(keyOf), keyOf(opening)),
            tabs: spieltage.map((spieltag) => ({
              id: keyOf(spieltag),
              label: nameOf(spieltag),
              panel: (
                <SpielList
                  spiele={spieltag.spiele.toSorted(byAnpfiff).map(spielRowOf)}
                  layout="cards"
                />
              ),
            })),
          },
    empty: { kind: "none", plural: COPY.spielplan.spieltage, glyph: "spielplan" },
  };
}
