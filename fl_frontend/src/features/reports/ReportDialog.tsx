"use client";

import { PUBLIC_COPY } from "@/core/copy/public";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { TURNSTILE_FIELD } from "@/core/turnstileToken";
import { Dialog } from "@/kit/Dialog";
import { EinwilligungLine } from "@/kit/EinwilligungLine";
import { RadioGroup } from "@/kit/RadioGroup";
import { TextField } from "@/kit/TextField";
import { useBotCheck } from "@/kit/useBotCheck";

import { reportPicture } from "./reportActs";

import type { BoxRules } from "@/core/boxRules";
import type { FLReportReason } from "@/core/generated/client/types";

const { pictureReason } = COPY.shared;
const REASONS = Object.keys(pictureReason) as FLReportReason[];

/** „Melden“ under the picture the viewer shows. */
export function ReportDialog({ id, noun, rules, siteKey }: { id: string; noun: "photo" | "logo"; rules: BoxRules; siteKey: string }) {
  // Compact, since the dialog's content on a 375-px phone is narrower than the 300 px the flexible widget takes.
  const check = useBotCheck({ siteKey, size: "compact" });
  return (
    <Dialog
      title={COPY.shared.withObject(COPY.shared[noun], "report")}
      act={{ verb: "report" }}
      run={async (formData) => {
        const request = await check.takeToken();
        if ("sentence" in request) return { ok: false, reason: request.sentence };
        formData.set(TURNSTILE_FIELD, request.token);
        return reportPicture(formData);
      }}
      rules={rules}
      carry={{ photo_id: id }}
      check={check.widget}
      trigger={{ label: COPY.shared.verb.report, leadingIcon: "report" }}>
      <RadioGroup
        label={COPY.shared.reason}
        name="reason"
        choices={REASONS.map((reason) => ({ id: reason, label: pictureReason[reason] }))}
      />
      <TextField
        label={COPY.shared.note}
        name="note"
        kind="paragraph"
      />
      <TextField
        label={COPY.shared.emailAddress}
        name="email"
        description={PUBLIC_COPY.report.addressDescription}
        kind="email"
        autofill="email"
      />
      <EinwilligungLine
        line={PUBLIC_COPY.report.goodFaith({ href: ROUTES.privacyNotice.path(), label: COPY.page.privacyNotice })}
        newTab
      />
    </Dialog>
  );
}
