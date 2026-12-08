import { COPY } from "@/core/copy/shared";
import { MailRow } from "@/kit/MailRow";
import { RadioGroup } from "@/kit/RadioGroup";

import { removePicture } from "./removalActs";

import type { BoxRules } from "@/core/boxRules";
import type { FLReportReason } from "@/core/generated/client/types";
import type { DialogAct } from "@/kit/dialogAct";

const { pictureReason } = COPY.shared;
const REASONS = Object.keys(pictureReason) as FLReportReason[];

/** The removal of a pupil's own photo or a club's logo, whose reason its person is mailed, `reason` the one a report gave. */
export const removalDialogAct = (noun: "photo" | "logo", id: string, rules: BoxRules, reason?: FLReportReason) =>
  ({
    title: COPY.shared.withObject(COPY.shared[noun], "remove"),
    act: { verb: "remove" },
    tone: "danger",
    run: removePicture,
    rules,
    carry: { photo_id: id },
    mail: (
      <MailRow
        kind="picture_removed"
        case={noun}
      />
    ),
    children: (
      <RadioGroup
        label={COPY.shared.reason}
        name="reason"
        defaultValue={reason}
        choices={REASONS.map((one) => ({ id: one, label: pictureReason[one] }))}
      />
    ),
  }) satisfies DialogAct<"danger">;
