import { notFound } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { ROUTES } from "@/core/routes";
import { adminSpielName, whenOf } from "@/features/spiele/blocks";
import { getSpielort } from "@/features/spielorte/queries";
import { adminIdParamOf } from "@/shared/utils/adminRead";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { saveSpielort } from "./saveSpielort";
import { SpielortEditor } from "./SpielortEditor";
import { valuesOf } from "./spielortValues";

import type { FLSpielJoinedAdmin } from "@/core/generated/client/types";
import type { CardActRowProps } from "@/kit/Card";
import type { Metadata } from "next";

type Props = PageProps<"/admin/spielorte/[spielort]">;

/** The venue the address names, retired or not: `null` for a malformed id and for one no venue holds. */
async function findSpielort(params: Props["params"]) {
  const id = await adminIdParamOf(params, "spielort");
  return id === null ? null : getSpielort(id);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(findSpielort(params), ({ spielort }) =>
    pageMetadata(ROUTES.adminSpielort, ROUTES.adminSpielort.path(spielort.id), { title: { record: spielort.name } }),
  );
}

/** A match still to come at the venue, leading to its editor. */
function spielRow(spiel: FLSpielJoinedAdmin): CardActRowProps & { id: string } {
  return {
    id: spiel.id,
    href: ROUTES.adminSpiel.path(spiel.saison_id, spiel.id),
    name: adminSpielName(spiel, ADMIN_COPY.spiel.number),
    line: whenOf(spiel),
  };
}

export default async function SpielortEditorPage({ params }: Props) {
  const found = await findSpielort(params);
  if (found === null) notFound();
  const { spielort } = found;
  return (
    <SpielortEditor
      title={{ record: spielort.name }}
      record={{ id: spielort.id, version: spielort.version, values: valuesOf(spielort) }}
      rules={boxRulesOf(saveSpielort)}
      retired={spielort.inactive_since !== null}
      // The retirement's own refusal, its matches listed above it.
      {...(found.spiele.length === 0 ? {} : { locked: ADMIN_COPY.schiedsrichter.retireLocked })}
      spiele={found.spiele.map(spielRow)}
    />
  );
}
