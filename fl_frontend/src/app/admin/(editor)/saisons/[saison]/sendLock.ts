import { ADMIN_COPY } from "@/core/copy/admin";

import type { Copy } from "@/core/copy";

const WORDS = ADMIN_COPY.saison;

/** Why no registration link can be mailed: its season takes no registration, so the link would open closed. */
export function sendLockOf({ end, isActive, paused }: { end: string | null; isActive: boolean; paused: boolean }): Copy | undefined {
  if (end === null) return WORDS.noRegistrierungWindow;
  if (!isActive) return WORDS.sendUntilActive;
  return paused ? WORDS.registrierungPaused : undefined;
}
