"use client";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";

import type { Copy } from "@/core/copy";

/** Its two acts, „Verwerfen“ alone where the save would refuse the proposal, or none where a save turned it down. */
type Acts =
  { onAdopt: () => void; onDiscard?: () => void } | { onAdopt?: never; onDiscard: () => void } | { onAdopt?: never; onDiscard?: never };

/**
 * One line adopting what somebody else proposed: „Übernehmen“ fills the fields from it, the save still the editor's
 * own, so the person checks the proposal before it is stored; „Verwerfen“, where given, turns it down on that save. A
 * proposal turned down stands as its muted text alone.
 */
export function AdoptLine({ text, onAdopt, onDiscard }: { text: Copy } & Acts) {
  if (onAdopt === undefined && onDiscard === undefined) return <p className="text-sm text-fg-muted">{text}</p>;
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-3 text-sm">
      <span>{text}</span>
      <div className="flex items-center gap-2">
        {onAdopt !== undefined && (
          <Button
            variant="secondary"
            label={COPY.shared.verb.adopt}
            onPress={onAdopt}
          />
        )}
        {onDiscard !== undefined && (
          <Button
            variant="secondary"
            label={COPY.shared.verb.discard}
            onPress={onDiscard}
          />
        )}
      </div>
    </div>
  );
}
