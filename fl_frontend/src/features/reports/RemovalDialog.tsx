"use client";

import { useState } from "react";

import { Dialog } from "@/kit/Dialog";
import { DraftUnsaved } from "@/kit/draftUnsaved";
import { FormClosed } from "@/kit/formClosed";
import { Picture } from "@/kit/Picture";
import { SectionAct } from "@/kit/SectionAct";

import { removalDialogAct } from "./removalDialogAct";

import type { BoxRules } from "@/core/boxRules";

export function RemovalDialog({ kind, id, rules }: { kind: "spieler" | "team"; id: string; rules: BoxRules }) {
  const [isOpen, setOpen] = useState(false);
  const noun = kind === "team" ? "logo" : "photo";
  const act = removalDialogAct(noun, id, rules);
  return (
    // The editor's unsaved draft and its closed season lock neither the act nor its field: a removal raises no version.
    <DraftUnsaved value={undefined}>
      <FormClosed value={false}>
        <Picture
          kind={kind}
          size={64}
          id={id}
        />
        <SectionAct acts={[{ label: act.title, tone: "danger", press: () => setOpen(true) }]} />
        <Dialog
          {...act}
          open={{ isOpen, onOpenChange: setOpen }}
        />
      </FormClosed>
    </DraftUnsaved>
  );
}
