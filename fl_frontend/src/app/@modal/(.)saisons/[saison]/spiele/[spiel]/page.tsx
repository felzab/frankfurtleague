import { resolveListedSaisonParam } from "@/features/saisons/resolvers";
import { spielPopupOf } from "@/features/spiele/popup";
import { SpielPopup } from "@/kit/SpielHead";
import { resolveObjectIdParam } from "@/shared/utils/routeParams";

/**
 * The address's one interceptor, in the root layout's slot: Next matches a root-level one from every address, and one in
 * a frame's layout would catch a season page's press too and hide that page beneath the frame's layout.
 */
export default async function SpielPopupPage({ params }: PageProps<"/saisons/[saison]/spiele/[spiel]">) {
  const spielId = await resolveObjectIdParam(params, "spiel");
  const saison = await resolveListedSaisonParam(params);
  return <SpielPopup {...await spielPopupOf(saison, spielId)} />;
}
