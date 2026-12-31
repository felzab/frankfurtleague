import type { FLSonderereignis } from "./generated/client/types";

// An abandoned match and one the league declared lost took place; after every other event there is no match to turn up for.
const TOOK_PLACE: ReadonlySet<FLSonderereignis | null> = new Set([null, "abgebrochen", "spielverlust_team1", "spielverlust_team2"]);

/** Whether a match takes place, or took place, for those who turn up to it. */
export const takesPlace = (sonderereignis: FLSonderereignis | null): boolean => TOOK_PLACE.has(sonderereignis);
