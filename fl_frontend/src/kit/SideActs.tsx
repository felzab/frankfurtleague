"use client";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { askingLook } from "./buttonStyles";
import { Menu } from "./Menu";

import type { Copy } from "@/core/copy";
import type { ReactNode } from "react";
import type { MenuEntry } from "./Menu";

/** One side act of a row: its words, its button's and its menu entry's alike, and what its press does. */
export type SideAct = {
  label: Copy;
  /** An act that destroys, in the danger look as a button and in the danger hue as a menu entry while it can run. */
  tone?: "danger";
  /** The act is under way: its button busy, or the „⋯“ that holds it. */
  isBusy?: boolean;
  /** Why the act cannot run on the record as it stands, which its button and its menu entry say; `onPress` never runs. */
  locked?: Copy;
  /**
   * Runs the act, or opens its question or its dialog. A press on the button or on the menu's entry calls it in the
   * press's own event, so an act behind the passkey touch asks it from that press.
   */
  onPress: () => void;
};

export const entryOf = ({ label, tone, locked, onPress }: SideAct): MenuEntry =>
  locked === undefined ? { kind: "action", label, tone, onAction: onPress } : { kind: "locked", label, reason: locked };

/**
 * A row's side acts, labelled buttons in a wide box and one „⋯“ in a narrow one, the list rather than the row deciding,
 * so the rows of one list stand alike.
 */
export function SideActs({ acts, children }: { acts: ReadonlyArray<SideAct>; children?: ReactNode }) {
  const menu = (
    <Menu
      label={COPY.template.more}
      placement="below"
      align="end"
      trigger={
        <Button
          icon="more"
          label={COPY.template.more}
          isBusy={acts.some((act) => act.isBusy === true)}
        />
      }
      groups={[acts.map(entryOf)]}
    />
  );
  return (
    <>
      {/* Both forms are drawn, and the list's box shows one, parting where its rows stack. */}
      <span className="contents stacked:hidden">
        {acts.map((act) => (
          <Button
            key={act.label}
            variant={askingLook(act.tone ?? "primary")}
            label={act.label}
            isBusy={act.isBusy}
            locked={act.locked}
            onPress={act.onPress}
          />
        ))}
      </span>
      <span className="hidden stacked:contents">{menu}</span>
      {children}
    </>
  );
}
