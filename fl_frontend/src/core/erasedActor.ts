import type { FLErasedActorMarker } from "./generated/client/types";

/**
 * What the backend stores where an erased person was a record's actor; a second spelling of it would print the marker
 * as an address.
 */
export const ERASED_ACTOR_MARKER = "ERASED" satisfies FLErasedActorMarker;
