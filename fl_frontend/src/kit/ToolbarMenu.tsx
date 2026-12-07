"use client";

import { useState } from "react";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { Dialog } from "./Dialog";
import { actLabel } from "./dialogAct";
import { Menu } from "./Menu";
import { entryOf } from "./SideActs";

import type { ListCreate } from "./ListPage";

/** A toolbar's split button: its main part opens the first act's dialog at one press, its „▾“ a menu of every act. */
export function ToolbarMenu({ main, more }: { main: ListCreate; more: readonly ListCreate[] }) {
  /** The label of the act whose dialog stands open. */
  const [opened, setOpened] = useState<string | null>(null);
  const pressOf = ({ act, locked }: ListCreate) => {
    const label = actLabel(act);
    return { label, locked, onPress: () => setOpened(label) };
  };
  const acts = [main, ...more];

  return (
    <>
      <div className="flex">
        <Button
          variant="primary"
          joined
          leadingIcon="create"
          {...pressOf(main)}
        />
        {/* The seam, in the page's own ground, so it parts the two fills in both themes and beside a dimmed part. */}
        <span className="w-px bg-bg" />
        <Menu
          label={COPY.template.more}
          placement="below"
          align="end"
          trigger={
            <Button
              icon="expand"
              joined
              label={COPY.template.more}
            />
          }
          groups={[acts.map((act) => entryOf(pressOf(act)))]}
        />
      </div>
      {acts.map(({ locked: _, ...act }) => {
        const label = actLabel(act.act);
        return (
          <Dialog
            key={label}
            {...act}
            open={{ isOpen: opened === label, onOpenChange: (isOpen) => setOpened(isOpen ? label : null) }}
          />
        );
      })}
    </>
  );
}
