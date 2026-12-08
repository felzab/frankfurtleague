"use client";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { removePicture } from "@/features/reports/removalActs";
import { ConfirmDialog } from "@/kit/ConfirmDialog";
import { MailRow } from "@/kit/MailRow";
import { useNavigate } from "@/kit/WholePage";

import { declineReport } from "./declineReport";

import type { ActionAnswer } from "@/core/action";
import type { FLReportReason } from "@/core/generated/client/types";
import type { ComponentProps } from "react";

const REPORT = ADMIN_COPY.report.object;

type Mail = ComponentProps<typeof MailRow>;

/** A report's two decisions, the removal giving the report's own reason. */
export function ReportActs({
  photo,
  noun,
  reason,
  mails,
}: {
  photo: string;
  noun: "photo" | "logo";
  reason: FLReportReason;
  /** The mail each decision owes, none where it tells nobody. */
  mails: { decline?: Mail; remove?: Mail };
}) {
  const navigate = useNavigate();
  const object = COPY.shared[noun];
  const decided = (act: () => Promise<ActionAnswer>) => async () => {
    const answer = await act();
    // Inside the question's transition, so the fresh read of a decided report, which is not found, never shows.
    if (answer.ok) navigate(ROUTES.adminReports.path(), { replace: true });
    return answer;
  };
  return (
    <>
      <ConfirmDialog
        question={{
          verb: "decline",
          subject: REPORT,
          consequence: ADMIN_COPY.report.backConsequence,
          tone: "primary",
          mail: mails.decline && <MailRow {...mails.decline} />,
        }}
        onConfirm={decided(() => declineReport({ photo_id: photo }))}
        trigger={{ label: COPY.shared.withObject(REPORT, "decline") }}
      />
      <ConfirmDialog
        question={{ verb: "remove", subject: object, tone: "danger", mail: mails.remove && <MailRow {...mails.remove} /> }}
        onConfirm={decided(() => removePicture({ photo_id: photo, reason }))}
        trigger={{ label: COPY.shared.withObject(object, "remove") }}
      />
    </>
  );
}
