"use client";

import { useState } from "react";

import { COPY } from "@/core/copy/shared";
import { Dialog } from "@/kit/Dialog";
import { DraftUnsaved } from "@/kit/draftUnsaved";
import { Facts } from "@/kit/Facts";
import { FormClosed } from "@/kit/formClosed";
import { MailRow } from "@/kit/MailRow";
import { Picture } from "@/kit/Picture";
import { RadioGroup } from "@/kit/RadioGroup";
import { SectionAct } from "@/kit/SectionAct";

import { removePicture } from "./removalActs";

import type { BoxRules } from "@/core/boxRules";
import type { FLReportReason } from "@/core/generated/client/types";

const { pictureReason } = COPY.shared;
const REASONS = Object.keys(pictureReason) as FLReportReason[];

/** A standing picture in an editor's section, and the dialog removing it for a reason its person or its team is told. */
export function RemovalDialog({
  kind,
  picture: { id, hidden },
  rules,
}: {
  kind: "spieler" | "team";
  picture: { id: string; hidden: boolean };
  rules: BoxRules;
}) {
  const [isOpen, setOpen] = useState(false);
  const noun = kind === "team" ? "logo" : "photo";
  const name = COPY.shared.withObject(COPY.shared[noun], "remove");
  return (
    // The editor's unsaved draft and its closed season lock neither the act nor its field: a removal raises no version.
    <DraftUnsaved value={undefined}>
      <FormClosed value={false}>
        <Picture
          kind={kind}
          size={64}
          id={id}
          view="admin"
          dimmed={hidden}
        />
        {hidden && <Facts facts={[{ label: COPY.shared.facts.state, value: COPY.shared.state.hidden }]} />}
        <SectionAct acts={[{ label: name, tone: "danger", press: () => setOpen(true) }]} />
        <Dialog
          title={name}
          act={{ verb: "remove" }}
          tone="danger"
          run={removePicture}
          rules={rules}
          carry={{ photo_id: id }}
          mail={
            <MailRow
              kind="picture_removed"
              case={noun}
            />
          }
          open={{ isOpen, onOpenChange: setOpen }}>
          <RadioGroup
            label={COPY.shared.reason}
            name="reason"
            choices={REASONS.map((reason) => ({ id: reason, label: pictureReason[reason] }))}
          />
        </Dialog>
      </FormClosed>
    </DraftUnsaved>
  );
}
