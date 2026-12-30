"use client";

import { useState, useTransition } from "react";

import { COPY } from "@/core/copy/shared";
import { discardChange } from "@/features/address-change/actions";
import { ConfirmDialog } from "@/kit/ConfirmDialog";
import { usePressAct } from "@/kit/PressAct";
import { SideActs } from "@/kit/SideActs";
import { usePasskeyTouch } from "@/kit/usePasskeyTouch";

import { resendChangeLink } from "./addressChangeActs";

import type { Fact } from "@/kit/Facts";
import type { SideAct } from "@/kit/SideActs";
import type { ReactElement } from "react";

/**
 * Each act asks the passkey touch from its own final press: the fresh link from its entry's or button's, the ending from
 * its question's, held here so that the entry and the button open one dialog.
 */
export function ChangeActs({
  id,
  resends,
  verb,
  facts,
  mail,
  holder,
}: {
  id: string;
  resends: boolean;
  verb: "discard" | "withdraw";
  facts: ReadonlyArray<Fact>;
  mail?: ReactElement;
  /** The address the page was drawn for, which each act posts. */
  holder: string;
}) {
  const touched = usePasskeyTouch(true);
  const resend = usePressAct(COPY.shared.toast.linkSent);
  const [isAsking, setAsking] = useState(false);
  // The ending runs after its question closed, so its button or the row's „⋯“ shows it running.
  const ending = useTransition();
  const [isEnding] = ending;

  const send: SideAct = {
    label: COPY.shared.withObject(COPY.shared.link, "send"),
    isBusy: resend.isBusy,
    onPress: () => resend.press(() => touched(resendChangeLink)({ address_change_id: id, holder })),
  };
  const end: SideAct = { label: COPY.shared.verb[verb], tone: "danger", isBusy: isEnding, onPress: () => setAsking(true) };

  return (
    <SideActs
      acts={resends ? [send, end] : [end]}
      wide>
      <ConfirmDialog
        question={
          isAsking
            ? {
                verb,
                subject: COPY.shared.addressChange.change,
                consequence: COPY.shared.addressChange.previousStays,
                facts,
                mail,
                tone: "danger",
              }
            : null
        }
        touch
        onConfirm={() => discardChange({ id, holder })}
        onClose={() => setAsking(false)}
        transition={ending}
      />
    </SideActs>
  );
}
