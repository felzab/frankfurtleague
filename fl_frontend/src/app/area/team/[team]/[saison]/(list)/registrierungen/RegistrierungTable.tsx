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
 * keeps the row last pressed, which it shows while it closes, though that row has left the list.
 */
export function RegistrierungTable({ head, rows, empty }: { head: TableHead; rows: readonly RegistrierungRow[]; empty: TableProps["empty"] }) {
  const [chosen, setChosen] = useState<RegistrierungEntry | null>(null);
  const [isOpen, setOpen] = useState(false);
  const listed = rows.find((row) => row.id === chosen?.decided.registrierung_id)?.entry;
  // The row last pressed as the read now holds it, else as it was pressed; before any press the first, held unseen.
  const shown = listed ?? chosen ?? rows[0]?.entry;

  return (
    <>
      <ListTable
        table={{
          ...head,
          label: COPY.page.registrierungen,
          rows: rows.map(({ entry, ...row }) => ({
            ...row,
            onOpen: () => {
              setChosen(entry);
              setOpen(true);
            },
          })),
          empty,
        }}
      />
      {shown !== undefined && (
        <RegistrierungDialog
          entry={shown}
          // Closed once its row has left the list, since nothing is left to decide.
          open={{ isOpen: isOpen && listed !== undefined, onOpenChange: setOpen }}
        />
      )}
    </>
  );
}
