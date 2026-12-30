import "server-only";

import { parseDate } from "@internationalized/date";

import { COPY } from "../copy/shared";
import { ContractBreakError } from "../errors";
import { dayOf, formatDateLong } from "../format";
import { SERVER_COPY } from "../serverCopy";

import type { CalendarDay } from "../format";
import type { FLWithdrawalNoticeData } from "../generated/client/types";
import type { Fact, Mail, Sentence } from "./emailShell";
import type { MailOrigin } from "./mailKinds";

const WORDS = SERVER_COPY.mail.withdrawalNotice;

/**
 * The day one month after the withdrawal, the month's last day where it lacks the day, as the administrators commit to
 * carrying a withdrawal out within.
 */
const deadlineOf = (withdrawnOn: CalendarDay): string => formatDateLong(parseDate(withdrawnOn).add({ months: 1 }).toString() as CalendarDay);

/** Every holder reads the same body, with no button: what the holder does happens outside the site. */
export function buildWithdrawalNoticeEmail(
  {
    name,
    as_schiedsrichter: asSchiedsrichter,
    seat,
    phone,
    withdrawn,
    whatsapp_elsewhere: whatsappElsewhere,
    erased,
    withdrawn_on: withdrawnOn,
  }: FLWithdrawalNoticeData,
  { origin }: MailOrigin,
): Mail {
  const [first, ...rest] = withdrawn.map((choice): Sentence =>
    choice === "whatsapp" && whatsappElsewhere ? WORDS.whatsappElsewhere : WORDS.act[choice],
  );
  if (first === undefined) throw new ContractBreakError("A withdrawal notice was handed out naming no consent.");
  const acts: [Sentence, ...Sentence[]] = [first, ...rest, WORDS.deadline(deadlineOf(dayOf(withdrawnOn)))];

  const facts: Fact[] = [
    // A withdrawal's lead names both.
    ...(erased && seat !== null
      ? [
          { label: COPY.shared.facts.team, value: seat.team },
          { label: COPY.shared.saison, value: seat.saison_id },
        ]
      : []),
    ...(phone === null ? [] : [{ label: COPY.shared.facts.phone, value: phone }]),
  ];
  const block = facts.length === 0 ? {} : { block: { title: WORDS.factsTitle, facts } };

  // An erasure's subject already names the act and the person, so its body opens on what to do.
  if (erased) return { audience: "notice", subjectLine: WORDS.erasedSubject(name), origin, paragraphs: [acts], ...block };

  return {
    audience: "notice",
    subjectLine: WORDS.subject(name),
    origin,
    opensOnNoun: true,
    paragraphs: [[WORDS.lead(name, withdrawn, seat, asSchiedsrichter)], acts],
    ...block,
  };
}
