"use client";

import { useState } from "react";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { stacked } from "./cardStyles";

import type { ReactElement } from "react";

/** The most rows a card of open work shows before the rest is asked for, the low end of the five to ten the owner named. */
const CAP = 5;

/**
 * A card's rows of open work: the first five where it holds more, and under them „Alle anzeigen“, which shows the rest
 * in place, as Primer's `NavList.GroupExpand` and Carbon's "Show more" reveal a list's overflow. The card's head counts
 * every row, so the count says what the press will show. Nothing is read again: the rows came with the page, and only
 * their showing waits.
 */
export function CappedRows({ rows }: { rows: ReadonlyArray<ReactElement> }) {
  const [isOpen, setOpen] = useState(false);
  if (isOpen || rows.length <= CAP) return rows;
  return (
    <>
      {rows.slice(0, CAP)}
      <div className={stacked({ class: "px-4 py-3" })}>
        <Button
          variant="secondary"
          label={COPY.template.showAll}
          onPress={() => setOpen(true)}
        />
      </div>
    </>
  );
}
