import "server-only";

import { dayOf } from "@/core/format";
import { SERVER_COPY } from "@/core/serverCopy";
import { TO_HOME } from "@/kit/StatusCard";

import type { FLBewerbungFormResponse } from "@/core/generated/client/types";
import type { EndState } from "@/kit/MailedPage";

const WORDS = SERVER_COPY.bewerbung.end;

/** The outcome replacing the form, a replayed press alike. */
export const SUBMITTED: EndState = { tone: "info", title: WORDS.submitted, next: TO_HOME };

/** The window's state is the server's whole judgement, so no date is compared here. */
export function endOf(window: FLBewerbungFormResponse["window"]): EndState | null {
  if (window === null) return { tone: "info", title: WORDS.none, next: TO_HOME };
  switch (window.state) {
    case "running":
      return null;
    case "ended":
      return { tone: "warn", title: WORDS.over, next: TO_HOME };
    case "upcoming":
      return { tone: "info", title: WORDS.opensOn(dayOf(window.start)), next: TO_HOME };
    case "closed":
      return { tone: "info", title: WORDS.closed, next: TO_HOME };
  }
}
