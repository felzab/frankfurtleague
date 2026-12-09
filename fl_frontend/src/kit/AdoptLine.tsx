"use client";

import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";

import type { Copy } from "@/core/copy";

/**
 * One line adopting what somebody else proposed: „Übernehmen“ fills the fields from it, the save still the editor's
 * own, so the person checks the proposal before it is stored; „Verwerfen“, where given, turns it down on that save.
 */
export function AdoptLine({ text, onAdopt, onDiscard }: { text: Copy; onAdopt: () => void; onDiscard?: () => void }) {
  return (
    <div className="flex w-full flex-wrap items-center justify-between gap-3 text-sm">
      <span>{text}</span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          label={COPY.shared.verb.adopt}
          onPress={onAdopt}
        />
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
