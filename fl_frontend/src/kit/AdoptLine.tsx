"use client";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";

import type { Copy } from "@/core/copy";

/** Either act or both; with neither, the line is a statement, muted where the proposal was turned down. */
export type AdoptActs =
  | { onAdopt: () => void; onDiscard?: () => void; turnedDown?: never }
  | { onAdopt?: never; onDiscard: () => void; turnedDown?: never }
  | { onAdopt?: never; onDiscard?: never; turnedDown: boolean };

/**
 * One line adopting what somebody else proposed: „Übernehmen“ fills the fields from it, the save still the editor's
 * own, so the person checks the proposal before it is stored; „Verwerfen“, where given, turns it down on that save.
 */
export function AdoptLine({ text, onAdopt, onDiscard, turnedDown }: { text: Copy } & AdoptActs) {
  if (turnedDown !== undefined) return <p className={turnedDown ? "text-sm text-fg-muted" : "text-sm"}>{text}</p>;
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
