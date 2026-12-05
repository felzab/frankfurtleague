import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { StatusPage } from "@/kit/StatusPage";

import type { WayOn } from "@/kit/StatusCard";

/** The person's own Übersicht, never a page of the frame the card stands in, whose address the card may be refusing. */
const AREA_HOME = { label: COPY.shared.end.toOverview, href: ROUTES.area.path() } as const satisfies WayOn;

export function AreaNotFound() {
  return (
    <StatusPage
      scope="area"
      title={SERVER_COPY.notFound}
      card={{ tone: "info", next: AREA_HOME }}
    />
  );
}
