import { ROUTES } from "@/core/routes";
import { pageMetadata } from "@/shared/utils/metadata";

import { standardSaison } from "../ownSaison";
import { SpielerOverview } from "./[saison]/SpielerOverview";

export const metadata = pageMetadata(ROUTES.areaSpieler);

export default function SpielerPage() {
  return <SpielerOverview saison={standardSaison("spieler")} />;
}
