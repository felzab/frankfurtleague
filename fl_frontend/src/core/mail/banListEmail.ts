import "server-only";

import { KONTAKT_EMAIL } from "../brand";
import { COPY } from "../copy/shared";
import { SERVER_COPY } from "../serverCopy";
import { OBJECTION } from "./emailShell";

import type { FLBanData } from "../generated/client/types";
import type { Mail } from "./emailShell";
import type { MailOrigin } from "./mailKinds";

const WORDS = SERVER_COPY.mail.ban;

export function buildBanEmail({ ban_reason, barred_until_saison_id }: FLBanData, { origin }: MailOrigin): Mail {
  return {
    audience: "notice",
    subjectLine: WORDS.subject,
    origin,
    paragraphs: [[WORDS.lead, WORDS.effect, WORDS.ends(barred_until_saison_id)]],
    block: { title: COPY.shared.ban, facts: [{ label: COPY.shared.reason, value: ban_reason }] },
    afterBlock: [
      // Art. 14: the rights, and that the ban outlasts an erasure, which would surprise its reader; the privacy notice
      // the footer links holds the basis and what is kept.
      [WORDS.afterErasure, WORDS.rights(KONTAKT_EMAIL)],
      // Art. 21 (4) asks that the right to object be brought to the reader's attention explicitly and separately at
      // the first communication, which this message is: its own paragraph, the last.
      [OBJECTION],
    ],
  };
}
