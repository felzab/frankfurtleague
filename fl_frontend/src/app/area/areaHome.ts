import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";

import type { WayOn } from "@/kit/StatusCard";

/** The person's own Übersicht, never a page of the frame the card stands in, whose address the card may be refusing. */
export const AREA_HOME = { label: COPY.shared.end.toOverview, href: ROUTES.area.path() } as const satisfies WayOn;
