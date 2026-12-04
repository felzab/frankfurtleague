import { notFound } from "next/navigation";

import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate, formatNumber } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { getSpielplan } from "@/features/saisons/queries";
import { publicSaisonOf, resolvePublicSaisonParam } from "@/features/saisons/resolvers";
import { flatMatchRowOf, sidesOf, whenOf } from "@/features/spiele/blocks";
import { byKickOff, spieltagNamer } from "@/features/spieltage/spieltagLabel";
import { ListPage } from "@/kit/ListPage";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { Copy } from "@/core/copy";
import type { FLSpielJoined } from "@/core/generated/client/types";
import type { Metadata } from "next";

type Props = PageProps<"/saisons/[saison]/search">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(publicSaisonOf(params), (saison) => pageMetadata(ROUTES.spielSearch, ROUTES.spielSearch.path(saison)));
}

async function readMatches(params: Props["params"]) {
  const spielplan = await getSpielplan(await resolvePublicSaisonParam(params));
  if (spielplan === null) notFound();
  const { spieltage } = spielplan;
  const nameOf = spieltagNamer(spieltage);
  return spieltage.flatMap((spieltag) => spieltag.spiele.toSorted(byKickOff).map((spiel) => ({ spiel, spieltag: nameOf(spieltag) })));
}

/** The date stands both as its card shows it and as a reader writes it, since a visitor may type either. */
function wordsOf(spiel: FLSpielJoined, spieltag: Copy): string {
  const { team1, team2 } = sidesOf(spiel);
  return [
    textOf(team1.name),
    textOf(team2.name),
    textOf(COPY.shared.phase[spiel.saison_phase]),
    textOf(spieltag),
    spiel.spielort?.name,
    whenOf(spiel),
    spiel.date === null ? null : formatDate(dayOf(spiel.date)),
    formatNumber(spiel.spiel_nr),
    spiel.schiedsrichter?.name,
  ]
    .filter((word) => word != null)
    .join(" ");
}

export default function SpielSearchPage({ params }: Props) {
  return (
    <ListPage
      head={{ scope: "saison", title: { route: "spielSearch" } }}
      list={{
        kind: "spiele",
        search: { label: COPY.shared.search(COPY.page.spiele) },
        content: readMatches(params).then((matches) => ({
          matches: matches.map(({ spiel, spieltag }) => ({ row: flatMatchRowOf(spiel), words: wordsOf(spiel, spieltag) })),
          empty: { kind: "none", plural: COPY.page.spiele, glyph: "search" },
        })),
      }}
    />
  );
}
