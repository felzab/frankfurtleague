import { frontend_config } from "@/core/config";
import { ROUTES } from "@/core/routes";

/** The serving origin, so a stack that is not production hands out no production address. */
export const servingOrigin = () => new URL(frontend_config.AUTH_URL).origin;

export const calendarAddress = (saison: string, team: string) => `${servingOrigin()}${ROUTES.calendar.path(saison, team)}`;
