import "server-only";

import { ContractBreakError } from "../errors";
import { SERVER_COPY } from "../serverCopy";

import type { FLWithdrawalNoticeData } from "../generated/client/types";
import type { Mail, Sentence } from "./emailShell";
import type { MailOrigin } from "./mailKinds";

const WORDS = SERVER_COPY.mail.withdrawalNotice;

/** Every holder reads the same body, with no button: what the holder does happens outside the site. */
export function buildWithdrawalNoticeEmail({ name, seat, withdrawn, erased }: FLWithdrawalNoticeData, { origin }: MailOrigin): Mail {
  const [first, ...rest] = withdrawn.map((choice): Sentence => WORDS.act[choice]);
  if (first === undefined) throw new ContractBreakError("A withdrawal notice was handed out naming no consent.");

  return {
    audience: "notice",
    subjectLine: erased ? WORDS.erasedSubject(name) : WORDS.subject(name),
    origin,
    opensOnNoun: true,
    paragraphs: [[erased ? WORDS.erased(name) : WORDS.lead(name, withdrawn, seat)], [first, ...rest]],
  };
}
