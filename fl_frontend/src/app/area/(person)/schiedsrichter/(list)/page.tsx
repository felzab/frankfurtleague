import { ROUTES } from "@/core/routes";
import { pageMetadata } from "@/shared/utils/metadata";

import { standardSaison } from "../../ownSaison";
import { SchiedsrichterOverview } from "./[saison]/SchiedsrichterOverview";

export const metadata = pageMetadata(ROUTES.areaSchiedsrichter);

export default function SchiedsrichterPage() {
  return <SchiedsrichterOverview saison={standardSaison("schiedsrichter")} />;
}
