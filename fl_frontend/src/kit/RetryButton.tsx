"use client";

import { useTransition } from "react";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";

/**
 * An error card's retry, busy until the refresh Next's `retry` starts commits, since React gives every transition
 * started in one press the same lane.
 */
export function RetryButton({ retry }: { retry: () => void }) {
  const [isRetrying, startRetry] = useTransition();
  return (
    <Button
      variant="primary"
      label={COPY.shared.verb.retry}
      isBusy={isRetrying}
      onPress={() => startRetry(retry)}
    />
  );
}
