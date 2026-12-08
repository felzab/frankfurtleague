"use client";

import { useState, useTransition } from "react";

import { COPY } from "@/core/copy/shared";

import { ConfirmDialog } from "./ConfirmDialog";
import { SideActs } from "./SideActs";

import type { ActionAnswer } from "@/core/action";
import type { Copy } from "@/core/copy";
import type { ReactElement } from "react";
import type { Fact } from "./Facts";

/**
 * A row's one side act ending what the row shows; a client module, since a server page cannot hand the question a
 * closure binding its record.
 */
export function RowAct({
  verb,
  subject,
  consequence,
  facts,
  mail,
  run,
  id,
  holder,
  locked,
}: {
  verb: "remove" | "withdraw";
  subject: Copy;
  consequence: Copy;
  facts: ReadonlyArray<Fact>;
  /** The question's `mail`. */
  mail?: ReactElement;
  /** The server action, which takes the row's record and the address the page was drawn for. */
  run: (input: { id: string; holder: string }) => Promise<ActionAnswer>;
  id: string;
  holder: string;
  /** Why the act cannot run on this row, such as on the reader's own: its button or its entry says so, and asks nothing. */
  locked?: Copy;
}) {
  const [isAsking, setAsking] = useState(false);
  // The act runs after its question closed, so its button or its „⋯“ shows it running.
  const acting = useTransition();
  const [isActing] = acting;
  return (
    <SideActs
      acts={[
        {
          label: COPY.shared.verb[verb],
          tone: "danger",
          isBusy: isActing,
          ...(locked === undefined ? {} : { locked }),
          onPress: () => setAsking(true),
        },
      ]}>
      <ConfirmDialog
        question={{ verb, subject, consequence, facts, mail, tone: "danger" }}
        touch
        onConfirm={() => run({ id, holder })}
        open={{ isOpen: isAsking, onOpenChange: setAsking }}
        transition={acting}
      />
    </SideActs>
  );
}
