import "server-only";

import { COPY } from "../copy/shared";
import { ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";

import type { FLPictureRemovedData, FLReportData, FLReportNoticeData } from "../generated/client/types";
import type { Mail } from "./emailShell";
import type { MailOrigin } from "./mailKinds";

const { report: REPORT, reportNotice: NOTICE, pictureRemoved: REMOVED } = SERVER_COPY.mail;

/** The receipt is a first contact, since anyone may type any address into the report. */
export function buildReportEmail({ stage }: FLReportData, { origin }: MailOrigin): Mail {
  const { subject, text } = REPORT.stage[stage];

  return {
    audience: stage === "received" ? "firstContact" : "notice",
    subjectLine: subject,
    origin,
    paragraphs: stage === "kept" ? [[text], [REPORT.closing]] : [[text]],
  };
}

/** The button opens the list, since a report's own page is gone once an administrator has decided it. */
export function buildReportNoticeEmail({ reason }: FLReportNoticeData, { origin }: MailOrigin): Mail {
  return {
    audience: "notice",
    subjectLine: NOTICE.subject,
    origin,
    opensOnNoun: true,
    paragraphs: [[NOTICE.text(reason)]],
    button: { label: ROUTES.adminReports.title, href: `${origin}${ROUTES.adminReports.path()}` },
  };
}

/** The statement of reasons Art. 17 DSA asks: the ground by its row, the terms it rests on by the button. */
export function buildPictureRemovedEmail({ object, reason }: FLPictureRemovedData, { origin }: MailOrigin): Mail {
  const named = REMOVED.object[object];

  return {
    audience: "notice",
    subjectLine: REMOVED.subject(named),
    origin,
    paragraphs: [[REMOVED.text(named)]],
    block: { title: COPY.shared[object], facts: [{ label: COPY.shared.reason, value: COPY.shared.pictureReason[reason] }] },
    afterBlock: [[REPORT.closing]],
    button: { label: COPY.page.terms, href: `${origin}${ROUTES.terms.path()}` },
  };
}
