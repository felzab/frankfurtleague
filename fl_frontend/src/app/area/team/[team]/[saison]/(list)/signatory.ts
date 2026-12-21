import { AREA_COPY } from "@/core/copy/area";

import type { Copy } from "@/core/copy";
import type { FLKontaktSeat } from "@/core/generated/client/types";
import type { TeamSeats } from "@/features/roles/personGuards";

/** The seats whose people sign the participation agreement for the team, the backend's `SIGNATORY_SEATS`. */
const SIGNATORY: ReadonlySet<FLKontaktSeat> = new Set(["ansprechperson", "stellvertretung"]);

/**
 * Why the acts binding the team, a match answer and an admission, stay locked to this person; `undefined` where one of
 * their seats signs for it, a Trainer who is also a signatory included.
 */
export const signatoryLock = (seats: TeamSeats): Copy | undefined =>
  seats.some(({ seat }) => SIGNATORY.has(seat)) ? undefined : AREA_COPY.team.signatoriesOnly;
