"use client";

import { COPY } from "@/core/copy/shared";
import { copyTextToClipboard } from "@/shared/utils/clipboard";

import { Button } from "./Button";
import { appToast } from "./Toast";

import type { Copy } from "@/core/copy";

/** A copy writes nothing, so it answers in its toast alone. */
export function copyWithToast(text: string) {
  void copyTextToClipboard(text).then((copied) => {
    appToast(copied ? "success" : "danger", copied ? COPY.shared.toast.copied : COPY.shared.failure.unexpected);
  });
}

export function CopyButton({ label, text }: { label: Copy; text: string }) {
  return (
    <Button
      variant="secondary"
      label={label}
      onPress={() => copyWithToast(text)}
    />
  );
}
