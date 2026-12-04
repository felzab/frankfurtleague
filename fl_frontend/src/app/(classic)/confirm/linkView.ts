import { COPY } from "@/core/copy/shared";
import { refusedAs } from "@/core/errors";
import { dayOf } from "@/core/format";
import { TO_ACCOUNT, TO_HOME } from "@/kit/StatusCard";

import type { Code } from "@/core/generated/client/types";
import type { EndState } from "@/kit/MailedPage";

/** A token no record holds, and one the backend will not parse: a dead link either way. */
const DEAD: ReadonlySet<Code> = new Set<Code>(["link_invalid", "payload_refused"]);

/** The refusals of an answer that say the link holds no more since the page opened: lapsed or mistyped. */
export const SPENT: ReadonlySet<Code> = new Set<Code>(["link_invalid", "link_expired"]);

/** The refusal of an answer saying the entry was confirmed already, in another tab or on another device. */
export const CONFIRMED: ReadonlySet<Code> = new Set<Code>(["confirmation_exists"]);

/**
 * A confirmation link's own read, `null` for a dead link. A failed read is no state of the link's: it reaches the
 * frame's error boundary, which logs it.
 */
export function linkViewOf<View>(read: Promise<View>): Promise<View | null> {
  return read.catch((error: unknown) => {
    if (refusedAs(error, DEAD)) return null;
    throw error;
  });
}

/**
 * A confirmation link opened again after its answer: `end`'s title with the day, and the one place to go next, Konto
 * after a confirmation and the start page, on the danger tint, after an objection.
 */
export function alreadyDone(answeredAt: string, kind: "confirmed" | "objected", end: EndState): { state: "end" } & EndState {
  const title = COPY.shared.end.doneOn(end.title, dayOf(answeredAt));
  return kind === "confirmed"
    ? { state: "end", tone: "info", title, next: TO_ACCOUNT }
    : { state: "end", tone: "danger", title, next: TO_HOME };
}
