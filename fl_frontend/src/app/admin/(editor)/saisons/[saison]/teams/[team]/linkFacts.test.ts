import { describe, expect, it } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";

import { linkFactsOf, sendLockOf } from "./linkFacts";

import type { FLTeamLinkState } from "@/core/generated/client/types";

const SENT: FLTeamLinkState = {
  invitation: { id: "6890a1b2c3d4e5f607260011", token: "Token", sent_at: "2026-09-02" },
  running: true,
  paused: false,
  skipped: "already_sent",
};

/* The box's second fact is the one place the team editor says what an entry through the link becomes: a day off by one
   names a nominee an ordinary entry, and nothing else on the page repeats it. */
describe("the link box's Nachnominierung day", () => {
  it("is the day after the window's end, which still takes an ordinary entry", () => {
    // A month's last day, so the day after is the next month's first.
    const [, nominee] = linkFactsOf(SENT, { registrierung_end: "2026-09-30", status: "active" });
    expect(nominee).toStrictEqual({ label: ADMIN_COPY.team.nomineeFrom, value: { record: "01.10.2026" }, figures: true });
  });
});

/* A running season storing no window keeps every link shut, and a box reading „Gesendet am …“ there sends the
   administrator after a club whose pupils can do nothing; a planned season's link is shut by design until its activation. */
describe("the link box's state where the season takes no registration", () => {
  it("says a running season stores no window, and leaves a planned one's mail standing", () => {
    const shut = { ...SENT, running: false };
    const [running] = linkFactsOf(shut, { registrierung_end: null, status: "active" });
    const [planned] = linkFactsOf(shut, { registrierung_end: null, status: "future" });

    expect(running?.value).toBe(ADMIN_COPY.saison.noRegistrierungWindow);
    expect(planned?.value).toStrictEqual(ADMIN_COPY.saison.linkSentOn("2026-09-02"));
  });
});

/* Sent while the season takes no registration, the link opens on a closed page, and nobody tells the club. */
describe("the link's send", () => {
  it.each([
    { state: "no window", end: null, status: "future", paused: false, reason: ADMIN_COPY.saison.noRegistrierungWindow },
    { state: "planned", end: "2026-09-30", status: "future", paused: true, reason: ADMIN_COPY.saison.sendUntilActive },
    { state: "paused", end: "2026-09-30", status: "active", paused: true, reason: ADMIN_COPY.saison.registrierungPaused },
    { state: "open", end: "2026-09-30", status: "active", paused: false, reason: undefined },
  ] as const)("is locked by the first reason that holds ($state)", ({ end, status, paused, reason }) => {
    expect(sendLockOf({ paused }, { registrierung_end: end, status })).toBe(reason);
  });
});

/* A finished season's closure is the lock line's alone, so a box saying „Abgeschlossen“ there, or the no-window line,
   reads the link another way than the season editor's links table does. */
describe("the link box's state in a finished season", () => {
  it("is the link's own, as the season editor's table states it", () => {
    const [state] = linkFactsOf({ ...SENT, running: false }, { registrierung_end: null, status: "past" });

    expect(state?.value).toStrictEqual(ADMIN_COPY.saison.linkSentOn("2026-09-02"));
  });
});
