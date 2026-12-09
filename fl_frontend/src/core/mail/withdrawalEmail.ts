import "server-only";

import { parseDate } from "@internationalized/date";

import { now } from "../clock";
import { ContractBreakError } from "../errors";
import { dayIn, formatDateLong } from "../format";
import { SERVER_COPY } from "../serverCopy";

import type { CalendarDay } from "../format";
import type { FLWithdrawalNoticeData } from "../generated/client/types";
import type { Mail, Sentence } from "./emailShell";
import type { MailOrigin } from "./mailKinds";

const WORDS = SERVER_COPY.mail.withdrawalNotice;

/**
 * The day one month after the mail goes out, the month's last day where it lacks the day, as the administrators commit
 * to carrying a withdrawal out within.
 */
const deadlineOf = (today: CalendarDay): string => formatDateLong(parseDate(today).add({ months: 1 }).toString() as CalendarDay);

/** Every holder reads the same body, with no button: what the holder does happens outside the site. */
export function buildWithdrawalNoticeEmail({ name, seat, withdrawn, erased }: FLWithdrawalNoticeData, { origin }: MailOrigin): Mail {
  const [first, ...rest] = withdrawn.map((choice): Sentence => WORDS.act[choice]);
  if (first === undefined) throw new ContractBreakError("A withdrawal notice was handed out naming no consent.");
  const acts: [Sentence, ...Sentence[]] = [first, ...rest, WORDS.deadline(deadlineOf(dayIn(now())))];

  // An erasure's subject already names the act and the person, so its body opens on what to do.
  if (erased) return { audience: "notice", subjectLine: WORDS.erasedSubject(name), origin, paragraphs: [acts] };

  return {
    audience: "notice",
    subjectLine: WORDS.subject(name),
    origin,
    opensOnNoun: true,
    paragraphs: [[WORDS.lead(name, withdrawn, seat)], acts],
  };
}
