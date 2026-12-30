import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getSaisonTeams } from "@/features/saisons/queries";
import { listedSaisonOf, resolveListedSaisonParam } from "@/features/saisons/resolvers";
import { austrittChip } from "@/features/teams/team";
import { filterValue } from "@/kit/filterValue";
import { ListPage } from "@/kit/ListPage";
import { ListTiles } from "@/kit/ListTable";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { Metadata } from "next";

type Props = PageProps<"/saisons/[saison]/teams">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(listedSaisonOf(params), (saison) =>
    pageMetadata(ROUTES.teams, ROUTES.teams.path(saison), { description: SERVER_COPY.description.teams(saison) }),
  );
}

export default async function TeamsPage({ params, searchParams }: Props) {
  const saison = await resolveListedSaisonParam(params);
  // A planned season answers its clubs' read as missing until its activation.
  const read = await getSaisonTeams(saison);
  const entered = read?.teams ?? [];
  const options = [...new Set(entered.map((team) => team.gruppe))]
    .sort()
    .map((gruppe) => ({ id: gruppe, label: SERVER_COPY.saison.gruppe(gruppe) }));
  const words = SERVER_COPY.saison.filter;
  const chosen = filterValue((await searchParams).gruppe, options);
  return (
    <ListPage
      head={{ scope: "saison", title: { route: "teams" } }}
      search={{ label: COPY.shared.search(COPY.page.teams) }}
      filters={[{ name: "gruppe", label: words.gruppe, all: words.all, options, value: chosen }]}>
      <ListTiles
        items={entered
          .filter((team) => chosen === null || team.gruppe === chosen)
          .sort((one, other) => one.name.localeCompare(other.name, "de"))
          .map((team) => ({
            tile: {
              name: { record: team.name },
              plaque: { record: team.shorthand },
              logo: team.logo_id,
              href: ROUTES.team.path(saison, team.id),
              line: SERVER_COPY.saison.gruppe(team.gruppe),
              muted: team.austritt_type !== null,
              ...(team.austritt_type === null ? {} : { chip: austrittChip(team.austritt_type) }),
            },
            words: `${team.name} ${team.shorthand}`,
          }))}
        empty={{
          kind: chosen === null ? "none" : "filter",
          sentence: read === null ? SERVER_COPY.saison.stage.teamsWithSpielplan : undefined,
          plural: COPY.page.teams,
          glyph: "teams",
        }}
      />
    </ListPage>
  );
}
