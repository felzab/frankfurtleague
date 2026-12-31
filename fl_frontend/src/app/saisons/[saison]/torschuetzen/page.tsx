import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { PictureView } from "@/features/reports/PictureView";
import { getTorschuetzen } from "@/features/saisons/queries";
import { arePeopleDeleted, isDecidedSaison, listedSaisonOf, resolveListedSaisonParam } from "@/features/saisons/resolvers";
import { spielerName } from "@/features/spieler/spielerName";
import { EmptyBox } from "@/kit/EmptyState";
import { ListPage } from "@/kit/ListPage";
import { TorschuetzenTable } from "@/kit/TorschuetzenTable";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import type { FLTorschuetze } from "@/core/generated/client/types";
import type { TorschuetzenRow } from "@/kit/TorschuetzenTable";
import type { Metadata } from "next";

type Props = PageProps<"/saisons/[saison]/torschuetzen">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(listedSaisonOf(params), (saison) =>
    pageMetadata(ROUTES.torschuetzen, ROUTES.torschuetzen.path(saison), { description: SERVER_COPY.description.torschuetzen(saison) }),
  );
}

const rowOf = (saison: string, pupil: FLTorschuetze): TorschuetzenRow => ({
  platz: pupil.platz,
  picture: (
    <PictureView
      kind="spieler"
      id={pupil.photo_id}
      name={spielerName(pupil)}
    />
  ),
  name: spielerName(pupil),
  ...(pupil.first_name === null ? {} : { href: ROUTES.team.path(saison, pupil.team_id) }),
  nummer: pupil.nummer === null ? null : { record: pupil.nummer },
  position: pupil.position === null ? null : { record: pupil.position },
  team: { name: { record: pupil.team_name }, plaque: { record: pupil.team_shorthand } },
  tore: pupil.tore,
});

export default async function TorschuetzenPage({ params }: Props) {
  const saison = await resolveListedSaisonParam(params);
  // As the squads: a pupil who plays on would stand here alone.
  const isDeleted = await arePeopleDeleted(saison);
  // A listed season the read answers with `null` is still to come, so it holds no goal yet.
  const torschuetzen = isDeleted ? [] : ((await getTorschuetzen(saison))?.torschuetzen ?? []);
  return (
    <ListPage head={{ scope: "saison", title: { route: "torschuetzen" } }}>
      {torschuetzen.length > 0 ? (
        <TorschuetzenTable rows={torschuetzen.map((pupil) => rowOf(saison, pupil))} />
      ) : (
        <EmptyBox
          // A finished season takes no report any more, so its goals were never recorded rather than still to come.
          kind={isDeleted ? "deleted" : (await isDecidedSaison(saison)) ? "unrecorded" : "none"}
          plural={COPY.spielplan.scorers}
          glyph="torschuetzen"
        />
      )}
    </ListPage>
  );
}
