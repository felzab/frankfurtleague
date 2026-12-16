"use client";

import { useState } from "react";

import { COPY } from "@/core/copy/shared";
import { ListTable } from "@/kit/ListTable";

import { RegistrierungDialog } from "./RegistrierungDialog";

import type { Words } from "@/core/copy";
import type { TableHead, TableProps, TableRow } from "@/kit/Table";
import type { RegistrierungEntry } from "./RegistrierungDialog";

/** The press opening its dialog is added here, since a server page may hand no function to a client component. */
export type RegistrierungRow = Pick<TableRow, "id" | "name" | "chip" | "cells"> & { line?: Words; entry: RegistrierungEntry };

/**
 * One dialog serves every row, mounted closed so that a press opens it by its state, as a held dialog asks, and it
 * keeps the row last pressed, which it shows while it closes.
 */
export function RegistrierungTable({ head, rows, empty }: { head: TableHead; rows: readonly RegistrierungRow[]; empty: TableProps["empty"] }) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [isOpen, setOpen] = useState(false);
  // The row last pressed as the read now holds it, else the first, which the closed dialog holds unseen.
  const shown = rows.find((row) => row.id === chosen) ?? rows[0];

  return (
    <>
      <ListTable
        table={{
          ...head,
          label: COPY.page.registrierungen,
          rows: rows.map(({ entry, ...row }) => ({
            ...row,
            onOpen: () => {
              setChosen(entry.decided.registrierung_id);
              setOpen(true);
            },
          })),
          empty,
        }}
      />
      {shown !== undefined && (
        <RegistrierungDialog
          entry={shown.entry}
          // Closed once its row has left the list, where the first row would stand under an open dialog.
          open={{ isOpen: isOpen && shown.id === chosen, onOpenChange: setOpen }}
        />
      )}
    </>
  );
}
