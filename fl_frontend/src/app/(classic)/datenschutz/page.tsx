import { ADDRESS_CHANGE_VALID_HOURS } from "@/core/addressChange";
import {
  ACTION_LOG_RETENTION_YEARS,
  ADDRESS_CHANGE_RETENTION_DAYS,
  BAN_DURATION_SAISONS,
  CONFIRMATION_DEADLINE_DAYS,
  MAILBOX_ANCHOR_RETENTION_HOURS,
  OUTBOX_RETENTION_DAYS,
} from "@/core/bounds";
import { KONTAKT_LINK } from "@/core/brand";
import { COPY } from "@/core/copy/shared";
import { DATENSCHUTZ_AS_OF } from "@/core/league";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { SESSION_EXPIRES_IN_DAYS } from "@/core/sessionLifetimes";
import { CODE_VALIDITY_MINUTES } from "@/core/signInCode";
import { ReadingPage } from "@/kit/Prose";
import { Table } from "@/kit/Table";
import { pageMetadata } from "@/shared/utils/metadata";

import type { CODE_MAIL_WINDOW_HOURS } from "@/core/signInCode";
import type { ProseBlock, ProseSection, ProseText } from "@/kit/Prose";

const words = SERVER_COPY.legal.privacyNotice;

const paragraph = (...text: ProseText): ProseBlock => ({ kind: "paragraph", text });

export const metadata = pageMetadata(ROUTES.privacyNotice, { description: SERVER_COPY.description.privacyNotice });

/** Every figure is read from the constant the code keeps, the backend's published ones included, so the notice states the bound. */
export default function PrivacyNoticePage() {
  const { controller, erasure, retention, rights } = words;
  const sections: ReadonlyArray<ProseSection> = [
    { heading: controller.heading, blocks: [paragraph(...controller.text(KONTAKT_LINK))] },
    { heading: words.basis.heading, blocks: [paragraph(words.basis.text)] },
    { heading: words.provided.heading, blocks: [paragraph(words.provided.text)] },
    { heading: words.website.heading, blocks: [paragraph(words.website.browser), paragraph(words.website.turnstile)] },
    {
      heading: words.published.heading,
      blocks: [
        paragraph(words.published.record),
        paragraph(words.published.names),
        paragraph(words.published.media),
        paragraph(words.published.organisers),
      ],
    },
    {
      heading: words.recipients.heading,
      blocks: [
        paragraph(words.recipients.lead),
        { kind: "list", items: words.recipients.items.map((item) => [item]) },
        paragraph(words.recipients.transfers),
      ],
    },
    {
      heading: retention.heading,
      blocks: [
        {
          kind: "table",
          table: (
            <Table
              label={retention.heading}
              nameLabel={retention.nameLabel}
              columns={[
                { key: "content", label: retention.content },
                { key: "period", label: retention.period },
              ]}
              rows={retention.rows.map((row) => ({
                id: row.name,
                name: row.name,
                cells: {
                  content: row.content,
                  period:
                    typeof row.period === "string"
                      ? row.period
                      : row.period({
                          confirmationDays: CONFIRMATION_DEADLINE_DAYS,
                          addressChangeLinkHours: ADDRESS_CHANGE_VALID_HOURS,
                          codeMinutes: CODE_VALIDITY_MINUTES,
                          hashHours: MAILBOX_ANCHOR_RETENTION_HOURS satisfies typeof CODE_MAIL_WINDOW_HOURS,
                          sessionDays: SESSION_EXPIRES_IN_DAYS,
                          banSaisons: BAN_DURATION_SAISONS,
                          addressChangeRetentionDays: ADDRESS_CHANGE_RETENTION_DAYS,
                          actionLogYears: ACTION_LOG_RETENTION_YEARS,
                          outboxRetentionDays: OUTBOX_RETENTION_DAYS,
                        }),
                },
              }))}
              // Its rows are fixed, so this state never shows; every table names one.
              empty={{ kind: "none", plural: retention.nameLabel }}
              prose
            />
          ),
        },
      ],
    },
    { heading: erasure.heading, blocks: [paragraph(erasure.text)] },
    {
      heading: rights.heading,
      blocks: [
        paragraph(...rights.text(KONTAKT_LINK)),
        { kind: "callout", callout: { tone: "info", title: rights.objection.title, text: rights.objection.text } },
        paragraph(rights.closing),
      ],
    },
  ];
  return (
    <ReadingPage
      title={COPY.page.privacyNotice}
      date={SERVER_COPY.legal.asOf(DATENSCHUTZ_AS_OF)}
      sections={sections}
    />
  );
}
