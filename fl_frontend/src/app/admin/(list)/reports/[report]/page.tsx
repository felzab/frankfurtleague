import { notFound } from "next/navigation";

import { getAdminHolder } from "@/core/auth/guards";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { formatInstantShort, formatNumber } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { getReport } from "@/features/reports/queries";
import { Dialog } from "@/kit/Dialog";
import { Facts } from "@/kit/Facts";
import { Picture } from "@/kit/Picture";
import { ReadPage } from "@/kit/ReadPage";
import { SectionTitle } from "@/kit/Section";
import { adminIdParamOf } from "@/shared/utils/adminRead";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { banDialog } from "../../ban-list/banDialog";
import { belongsTo } from "../belongsTo";
import { ReportActs } from "./ReportActs";

import type { FLReportResponse } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";
import type { ReadRecord } from "@/kit/ReadPage";
import type { Metadata } from "next";
import type { ComponentProps } from "react";

type Props = PageProps<"/admin/reports/[report]">;

const WORDS = ADMIN_COPY.report;

async function findReport(params: Props["params"]) {
  const id = await adminIdParamOf(params, "report");
  return id === null ? null : getReport(id);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(findReport(params), ({ photo_id }) =>
    pageMetadata(ROUTES.adminReport, ROUTES.adminReport.path(photo_id), { title: WORDS.object }),
  );
}

function pictureFact(picture: FLReportResponse["belongs_to"]): Fact {
  const { noun, name, href } = belongsTo(picture);
  const label = COPY.shared[noun];
  return href === null ? { label, value: name } : { label, link: { href, label: name } };
}

function factsOf({ reason, note, email, received_at }: FLReportResponse["reports"][number]): Fact[] {
  return [
    { label: COPY.shared.reason, value: COPY.shared.pictureReason[reason] },
    { label: COPY.shared.note, value: note === null ? COPY.shared.noValue : { record: note } },
    { label: COPY.shared.facts.received, value: { record: formatInstantShort(received_at) } },
    email === null
      ? { label: COPY.shared.emailAddress, value: COPY.shared.noValue }
      : { label: COPY.shared.emailAddress, link: { href: `mailto:${email}`, label: { record: email } } },
  ];
}

function mailsOf({ belongs_to: { kind }, reports }: FLReportResponse): ComponentProps<typeof ReportActs>["mails"] {
  return {
    ...(reports.every(({ email }) => email === null)
      ? {}
      : { decline: { kind: "report", case: "kept" }, remove: { kind: "report", case: "removed" } }),
    // Shown in place of the reporter's, since a question shows one mail and this one gives the reason.
    ...(kind === "spiel" ? {} : { remove: { kind: "picture_removed", case: kind === "team" ? "logo" : "photo" } }),
  };
}

async function readRecord(params: Props["params"]): Promise<ReadRecord> {
  const [report, holder] = await Promise.all([findReport(params), getAdminHolder()]);
  if (report === null) notFound();
  const { photo_id, belongs_to, reason, reports, person } = report;
  return {
    title: WORDS.object,
    groups: [
      {
        kind: "drawn",
        content: (
          <>
            <Picture
              kind={belongs_to.kind}
              size="report"
              id={photo_id}
            />
            {reports.map((one, index) => (
              <Facts
                key={index}
                facts={index === 0 ? [pictureFact(belongs_to), ...factsOf(one)] : factsOf(one)}
              />
            ))}
            {person !== null && (
              <>
                {/* A title of their own, since a reporter's address above carries the same label. */}
                <SectionTitle text={COPY.shared.spieler} />
                <Facts
                  facts={[
                    { label: COPY.shared.emailAddress, value: { record: person.email, address: true } },
                    { label: WORDS.removedCount, value: { record: formatNumber(person.removed_count) }, figures: true },
                  ]}
                />
              </>
            )}
          </>
        ),
      },
    ],
    acts: [
      ...(person === null
        ? []
        : [
            <Dialog
              key="ban"
              {...banDialog(holder, person.email)}
              trigger={{ label: COPY.shared.withObject(COPY.shared.ban, "enter") }}
            />,
          ]),
      <ReportActs
        key="decide"
        photo={photo_id}
        noun={belongsTo(belongs_to).noun}
        reason={reason}
        mails={mailsOf(report)}
      />,
    ],
  };
}

export default function ReportPage({ params }: Props) {
  return (
    <ReadPage
      scope="area"
      record={readRecord(params)}
    />
  );
}
