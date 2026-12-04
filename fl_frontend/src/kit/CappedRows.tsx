"use client";

import { useState } from "react";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { stacked } from "./cardStyles";

import type { ReactElement } from "react";

const CAP = 5;

/** A card's rows of open work, „Alle anzeigen“ showing the rest in place, since every row came with the page. */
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
