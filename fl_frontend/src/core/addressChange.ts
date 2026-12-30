import type { FLAddressChangeValidHours, FLAddressChangeWaitingPeriodDays } from "./generated/client/types";

/**
 * How long an address change's link stays open, held by `satisfies` to the backend's published bound, as the wait below
 * is, so a page and a mail state the instant the backend refuses at.
 */
export const ADDRESS_CHANGE_VALID_HOURS = 24 satisfies FLAddressChangeValidHours;

/** How long a lost-mailbox change waits after its confirmation, so the address on file can still stop it. */
export const ADDRESS_CHANGE_WAITING_PERIOD = { days: 7 } as const satisfies { days: FLAddressChangeWaitingPeriodDays };
