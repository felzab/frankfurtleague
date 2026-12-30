import { ROUTES } from "@/core/routes";
import { getAdminSaisons } from "@/features/saisons/queries";
import { selectSaison } from "@/features/saisons/resolvers";
import { pageMetadata } from "@/shared/utils/metadata";

import { AdminOverview } from "./saisons/[saison]/AdminOverview";

export const metadata = pageMetadata(ROUTES.admin);

/** The address a link uses where it cannot know the season. */
export default async function AdminPage() {
  // The read is the frame's own, so it costs the page no request of its own.
  const { saisons } = await getAdminSaisons();
  return <AdminOverview saison={selectSaison(saisons)?.id ?? null} />;
}
