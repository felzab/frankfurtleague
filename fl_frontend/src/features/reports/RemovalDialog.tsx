"use client";

import { useState } from "react";

import { COPY } from "@/core/copy/shared";
import { Dialog } from "@/kit/Dialog";
import { DraftUnsaved } from "@/kit/draftUnsaved";
import { FormClosed } from "@/kit/formClosed";
import { Picture } from "@/kit/Picture";
import { SectionAct } from "@/kit/SectionAct";

import { removalDialogAct } from "./removalDialogAct";

import type { BoxRules } from "@/core/boxRules";

/** The picture and its removal, locked where `id` is null and the default picture stands. */
export function RemovalDialog({ kind, id, rules }: { kind: "spieler" | "team"; id: string | null; rules: BoxRules }) {
  const [isOpen, setOpen] = useState(false);
  const noun = kind === "team" ? "logo" : "photo";
  return (
    // The editor's unsaved draft and its closed season lock neither the act nor its field: a removal raises no version.
    <DraftUnsaved value={undefined}>
      <FormClosed value={false}>
        <Picture
          kind={kind}
          size={64}
          id={id}
        />
        <SectionAct
          acts={[
            {
              label: COPY.shared.withObject(COPY.shared[noun], "remove"),
              tone: "danger",
              press: () => setOpen(true),
              ...(id === null ? { locked: true } : {}),
            },
          ]}
        />
        {id !== null && (
          <Dialog
            {...removalDialogAct(noun, id, rules)}
            open={{ isOpen, onOpenChange: setOpen }}
          />
        )}
      </FormClosed>
    </DraftUnsaved>
  );
}
