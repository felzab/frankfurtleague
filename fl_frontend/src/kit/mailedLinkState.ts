import { COPY } from "@/core/copy/shared";

import type { EndState } from "./MailedPage";
import type { WayOn } from "./StatusCard";

// Apart from `MailedPage`, whose one-shot form brings the client's stack to every route importing it, and from
// `mailedMetadata`, whose share image brings the server catalogue.

/** The link no longer valid, one message for an expired, mistyped, tampered or since replaced link alike. */
export function linkInvalid(next: WayOn): EndState {
  return { tone: "warn", title: COPY.template.linkInvalid, sentence: COPY.template.newerMail, next };
}
