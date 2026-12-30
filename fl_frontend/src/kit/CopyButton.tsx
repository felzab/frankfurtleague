"use client";

import { COPY } from "@/core/copy/shared";
import { copyTextToClipboard } from "@/shared/utils/clipboard";

import { Button } from "./Button";
import { appToast } from "./Toast";

import type { Copy } from "@/core/copy";

/** A copy writes nothing, so it answers in its toast alone. */
export function copyWithToast(text: string, done: Copy = COPY.shared.toast.copied) {
  void copyTextToClipboard(text).then((copied) => {
    appToast(copied ? "success" : "danger", copied ? done : COPY.shared.failure.unexpected);
  });
}

export function CopyButton({
  label,
  text,
  done,
}: {
  label: Copy;
  text: string;
  /** The toast where „Kopiert“ leaves out what to do next. */
  done?: Copy;
}) {
  return (
    <Button
      variant="secondary"
      label={label}
      onPress={() => copyWithToast(text, done)}
    />
  );
}
