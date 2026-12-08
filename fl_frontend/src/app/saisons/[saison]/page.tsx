import { notFound } from "next/navigation";
import { connection } from "next/server";

import { now } from "@/core/clock";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getSaisonTeams, getSpielplan, getStages } from "@/features/saisons/queries";
import { publicSaisonOf, resolvePublicSaisonParam } from "@/features/saisons/resolvers";
import { ListPage } from "@/kit/ListPage";
import { StageLine } from "@/kit/StageLine";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { lineOf } from "./stages";

import type { Metadata } from "next";

type Props = PageProps<"/saisons/[saison]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(publicSaisonOf(params), (saison) =>
    pageMetadata(ROUTES.saison, ROUTES.saison.path(saison), { description: SERVER_COPY.description.saison(saison) }),
  );
}

export default function SaisonPage({ params }: Props) {
  return (
    <ListPage
      head={{ scope: "saison", title: { route: "saison" } }}
      list={{ kind: "drawn", content: readLine(params) }}
    />
  );
}

async function readLine(params: Props["params"]) {
  const id = await resolvePublicSaisonParam(params);
  const [stages, spielplan, teams] = await Promise.all([getStages(id), getSpielplan(id), getSaisonTeams(id)]);
  if (stages === null) notFound();
  // The countdown reads the clock, which Next refuses in a prerender even after the address is known.
  await connection();
  return (
    <StageLine
      label={COPY.shared.saisonName(id)}
      stages={lineOf({
        id,
        stages,
        spieltage: spielplan?.spieltage ?? [],
        teams: teams?.teams ?? [],
        started: Date.parse(stages.starts_at) <= now().getTime(),
      })}
    />
  );
}
