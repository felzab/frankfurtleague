import "server-only";

import { COPY } from "../copy/shared";
import { dayOf, formatDateLong } from "../format";
import { SERVER_COPY } from "../serverCopy";
import { OBJECTION } from "./emailShell";

import type { FLBanData } from "../generated/client/types";
import type { Mail } from "./emailShell";
import type { MailOrigin } from "./mailKinds";

const WORDS = SERVER_COPY.mail.ban;

export function buildBanEmail({ ban_reason, last_day }: FLBanData, { origin }: MailOrigin): Mail {
  return {
    audience: "notice",
    subjectLine: WORDS.subject,
    origin,
    paragraphs: [[WORDS.lead, WORDS.effect, WORDS.ends(formatDateLong(dayOf(last_day)))]],
    block: { title: COPY.shared.ban, facts: [{ label: COPY.shared.reason, value: ban_reason }] },
    afterBlock: [
      // Art. 21 (4) asks that the right to object be brought to the reader's attention explicitly and separately at
      // the first communication, which this message is: its own paragraph, the last.
      [OBJECTION],
    ],
  };
}
