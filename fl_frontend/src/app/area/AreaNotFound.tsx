import { SERVER_COPY } from "@/core/serverCopy";
import { StatusPage } from "@/kit/StatusPage";

import { AREA_HOME } from "./areaHome";

export function AreaNotFound() {
  return (
    <StatusPage
      scope="area"
      title={SERVER_COPY.notFound}
      card={{ tone: "info", next: AREA_HOME }}
    />
  );
}
