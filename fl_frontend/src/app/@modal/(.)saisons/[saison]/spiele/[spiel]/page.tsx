import { resolvePublicSaisonParam } from "@/features/saisons/resolvers";
import { spielPopupOf } from "@/features/spiele/popup";
import { SpielPopup } from "@/kit/SpielHead";
import { resolveObjectIdParam } from "@/shared/utils/routeParams";

import type { SpielPopupContent } from "@/kit/SpielHead";

/**
 * The address's one interceptor, in the root layout's slot: Next matches a root-level one from every address, and one in
 * a frame's layout would catch a season page's press too and hide that page beneath the frame's layout.
 */
export default function SpielPopupPage({ params }: PageProps<"/saisons/[saison]/spiele/[spiel]">) {
  return <SpielPopup popup={readPopup(params)} />;
}

async function readPopup(params: Promise<{ saison: string; spiel: string }>): Promise<SpielPopupContent> {
  const spielId = await resolveObjectIdParam(params, "spiel");
  const saison = await resolvePublicSaisonParam(params);
  return spielPopupOf(saison, spielId);
}
