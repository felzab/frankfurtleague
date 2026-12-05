import { refusedAs } from "@/core/errors";

import type { Code } from "@/core/generated/client/types";

/**
 * Every live or ended change answers in a 200, so these alone mean the dead link, and a refusal of the key or the route
 * is a deploy's fault, which reaches the error boundary as a failed read.
 */
const DEAD_LINK: ReadonlySet<Code> = new Set<Code>(["body_unreadable", "payload_refused", "link_invalid"]);

export const readsAsDeadLink = (error: unknown): boolean => refusedAs(error, DEAD_LINK);

/** One end for every refusal of an answer or a stop, so that the link's holder learns nothing about who holds an address. */
const LINK_ENDED: ReadonlySet<Code> = new Set<Code>([
  "body_unreadable",
  "payload_refused",
  "link_invalid",
  "link_expired",
  "address_change_ended",
  "address_change_nothing",
  "address_change_taken",
  "duplicate_key",
]);

export const endsTheLink = (error: unknown): boolean => refusedAs(error, LINK_ENDED);
