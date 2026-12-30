"use client";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";

/** Opens the browser's print dialog, which every phone and computer saves a PDF from. */
export function PrintButton() {
  return (
    <Button
      variant="secondary"
      label={COPY.template.savePdf}
      onPress={() => {
        window.print();
      }}
    />
  );
}
