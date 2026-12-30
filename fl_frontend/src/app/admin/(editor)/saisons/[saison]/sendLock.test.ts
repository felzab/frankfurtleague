import { describe, expect, it } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";

import { sendLockOf } from "./sendLock";

const WORDS = ADMIN_COPY.saison;

/* Sent while the season takes no registration, the link opens on a closed page, and nobody tells the club. */
describe("the registration link's send", () => {
  it.each([
    { state: "no window", end: null, isActive: false, paused: false, reason: WORDS.noRegistrierungWindow },
    { state: "planned", end: "2026-09-30", isActive: false, paused: true, reason: WORDS.sendUntilActive },
    { state: "paused", end: "2026-09-30", isActive: true, paused: true, reason: WORDS.registrierungPaused },
    { state: "open", end: "2026-09-30", isActive: true, paused: false, reason: undefined },
  ])("is locked by the first reason that holds ($state)", ({ reason, ...saison }) => {
    expect(sendLockOf(saison)).toBe(reason);
  });
});
