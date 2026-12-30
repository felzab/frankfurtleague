import { COPY } from "@/core/copy/shared";

import type { Copy } from "@/core/copy";
import type { EndState, MailedState } from "./MailedPage";
import type { WayOn } from "./StatusCard";

// Apart from `MailedPage`, whose one-shot form brings the client's stack to every route importing it, and from
// `mailedMetadata`, whose share image brings the server catalogue.

/** The link no longer valid, one message for an expired, mistyped or tampered link alike, `sentence` its page's way on. */
export function linkInvalid(next: WayOn, sentence?: Copy): EndState {
  return { tone: "warn", title: COPY.template.linkInvalid, sentence, next };
}

/** The page opened without its link: another browser than the mail's, or a page loaded again after the link's hour. */
export function linkMissing(next: WayOn): MailedState {
  return { state: "end", tone: "info", title: COPY.template.linkMissing, next };
}
