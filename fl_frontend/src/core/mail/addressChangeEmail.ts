import "server-only";

import { ADDRESS_CHANGE_VALID_HOURS, ADDRESS_CHANGE_WAITING_PERIOD } from "../addressChange";
import { ACCOUNT_COPY } from "../copy/account";
import { COPY } from "../copy/shared";
import { formatInstant } from "../format";
import { mailedLinkTo, ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";

import type { FLAddressChangeDiscardedData, FLAddressChangeEffectiveData } from "../generated/client/types";
import type { Mail } from "./emailShell";
import type { MailLink, MailOrigin } from "./mailKinds";

const WORDS = SERVER_COPY.addressChange;

/** The link to the new address, asking only whether the mailbox is theirs and naming no record, the change moving every one. */
export function buildAddressChangeEmail({ origin, token }: MailLink): Mail {
  // One wording for the mail's subject, its button and the title of the page the button opens.
  const subjectLine = COPY.shared.withObject(COPY.shared.emailAddress, "confirm");
  return {
    audience: "security",
    subjectLine,
    origin,
    paragraphs: [
      [SERVER_COPY.mail.addressChange.administrator.lead, WORDS.new.waits(ADDRESS_CHANGE_WAITING_PERIOD)],
      [SERVER_COPY.mail.linkValidFor(ADDRESS_CHANGE_VALID_HOURS)],
    ],
    button: { label: subjectLine, href: mailedLinkTo(origin, ROUTES.addressChangeConfirmation, token) },
  };
}

/**
 * The mail to the address on file, naming no new address, since the change may be somebody else's mistake or a pretext
 * and a mail travels further than the page it links.
 */
export function buildAddressChangeNoticeEmail({ origin, token }: MailLink): Mail {
  const { noticeSubject, noticeLead, waits, noticeStop } = SERVER_COPY.mail.addressChange.administrator;
  return {
    audience: "security",
    // Telling of the change and asking nothing: a real holder refuses a pretext by the stop alone.
    subjectLine: noticeSubject,
    origin,
    paragraphs: [[noticeLead, waits(ADDRESS_CHANGE_WAITING_PERIOD), noticeStop]],
    // The stop: no link approves anything.
    button: { label: ACCOUNT_COPY.address.stop, href: mailedLinkTo(origin, ROUTES.addressChangeConfirmation, token) },
  };
}

/**
 * The completion notice, with no control and no new address, the security audience's own last line being the way to
 * repudiate the change (NIST SP 800-63B-4: "clear instructions, including contact information").
 */
export function buildAddressChangeEffectiveEmail({ instant }: FLAddressChangeEffectiveData, { origin }: MailOrigin): Mail {
  const { subject, lead } = SERVER_COPY.mail.addressChange.effective;
  return {
    audience: "security",
    subjectLine: subject,
    origin,
    // Never says the old address stops signing in: a seat not yet confirmed stays behind and still signs in there.
    paragraphs: [[lead(formatInstant(instant))]],
  };
}

/** The new mailbox's notice that a confirmed change did not take effect, giving no reason, since its holder may be a stranger. */
export function buildAddressChangeDiscardedEmail(_data: FLAddressChangeDiscardedData, { origin }: MailOrigin): Mail {
  const { subject, lead } = SERVER_COPY.mail.addressChange.discarded;
  return {
    audience: "security",
    subjectLine: subject,
    origin,
    paragraphs: [[lead]],
  };
}
