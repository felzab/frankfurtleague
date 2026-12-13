// @vitest-environment jsdom
import { act } from "react";

import { within } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PUBLIC_COPY } from "@/core/copy/public";
import { DAY_MS, HOUR_MS, MINUTE_MS, SECOND_MS } from "@/core/timeUnits";

import { Countdown } from "./Countdown";

const START = "2027-03-13T17:00:00.000Z";
const AT_START = Date.parse(START);
// Two days, three hours and four minutes before the season's start, and half a minute more.
const SEED = AT_START - 2 * DAY_MS - 3 * HOUR_MS - 4 * MINUTE_MS - 30 * SECOND_MS;

const { days, hours, minutes } = PUBLIC_COPY.landing.saison;

/** What the count reads. */
const countIn = (root: HTMLElement) => within(root).getByRole("timer").textContent;

/** The count's reading of these days, hours and minutes, each figure before its unit. */
const reading = (d: number, h: number, m: number) => `${String(d)}${days(d)}${String(h)}${hours(h)}${String(m)}${minutes(m)}`;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the countdown", () => {
  it("hydrates the server's markup without a mismatch, then counts from the visitor's clock", async () => {
    const markup = renderToString(
      <Countdown
        target={START}
        seed={SEED}
      />,
    );
    const container = document.createElement("div");
    container.innerHTML = markup;
    document.body.append(container);
    expect(countIn(container)).toBe(reading(2, 3, 4));

    // The visitor's clock stands ten minutes past the server's, so a first render reading it would differ.
    vi.setSystemTime(SEED + 10 * MINUTE_MS);
    const mismatches: unknown[] = [];
    await act(async () => {
      hydrateRoot(
        container,
        <Countdown
          target={START}
          seed={SEED}
        />,
        { onRecoverableError: (error) => mismatches.push(error) },
      );
    });
    expect(mismatches).toStrictEqual([]);
    expect(countIn(container)).toBe(reading(2, 2, 54));

    // Thirty seconds on, the next whole minute runs out and the minutes figure drops.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_001);
    });
    expect(countIn(container)).toBe(reading(2, 2, 53));
    container.remove();
  });
});
