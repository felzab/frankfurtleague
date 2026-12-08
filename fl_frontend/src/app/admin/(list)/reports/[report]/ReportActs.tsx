"use client";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { removePicture } from "@/features/reports/removalActs";
import { removalDialogAct } from "@/features/reports/removalDialogAct";
import { ConfirmDialog } from "@/kit/ConfirmDialog";
import { Dialog } from "@/kit/Dialog";
import { MailRow } from "@/kit/MailRow";
import { useNavigate } from "@/kit/WholePage";

import { declineReport } from "./declineReport";

import type { ActionAnswer } from "@/core/action";
import type { BoxRules } from "@/core/boxRules";
import type { FLReportResponse } from "@/core/generated/client/types";

const REPORT = ADMIN_COPY.report.object;

export function ReportActs({
  photo,
  kind,
  reason,
  newest,
  answers,
  rules,
}: {
  photo: string;
  kind: FLReportResponse["belongs_to"]["kind"];
  reason: FLReportResponse["reason"];
  /** The newest report's moment, so that a decline ends none the page did not show. */
  newest: string;
  /** Whether a reporter gave an address, whom the decision mails. */
  answers: boolean;
  /** The removal's. */
  rules: BoxRules;
}) {
  const navigate = useNavigate();
  const remove = removalDialogAct(kind === "team" ? "logo" : "photo", photo, rules, reason);
  const mailed = (stage: "kept" | "removed") =>
    answers ? (
      <MailRow
        kind="report"
        case={stage}
      />
    ) : undefined;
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
          tone: "primary",
          mail: mailed("kept"),
        }}
        onConfirm={decided(() => declineReport({ photo_id: photo, newest }))}
        trigger={{ label: COPY.shared.withObject(REPORT, "decline") }}
      />
      {kind === "spiel" ? (
        <ConfirmDialog
          question={{ verb: "remove", subject: COPY.shared.photo, tone: "danger", mail: mailed("removed") }}
          onConfirm={decided(() => removePicture({ photo_id: photo, reason }))}
          trigger={{ label: remove.title }}
        />
      ) : (
        // Asked the reason, since the picture's person is mailed it as the league's own.
        <Dialog
          {...remove}
          leadsTo={ROUTES.adminReports.path()}
          trigger={{ label: remove.title }}
        />
      )}
    </>
  );
}
