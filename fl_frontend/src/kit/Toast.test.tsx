// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";

import { appToast, toastAnswer, ToastRegion } from "./Toast";

const TITLE = COPY.shared.failure.unexpected;
/** An act's done word other than the answers' own. */
const SET = COPY.shared.toast.done.set;

// The queue is the module's own, shared by every test here: each toast leaves before the next test, a done act's on
// the timer its region started and any other by its close button, pressed while the test's region still stands.
beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  for (const close of screen.queryAllByRole("button", { name: COPY.shared.close })) if (close.isConnected) act(() => close.click());
  act(() => {
    vi.runAllTimers();
  });
  vi.useRealTimers();
});

describe("the toast region", () => {
  // A navigation from one frame to the other mounts the other frame's region while a toast is still showing.
  it("draws a toast raised before its region mounts", () => {
    act(() => appToast("danger", TITLE));
    render(<ToastRegion frame="classic" />);

    expect(screen.getByText(TITLE)).toBeTruthy();
  });

  // The harm: done words piled over a phone's first rows, or a refusal gone before its person read it.
  it("holds one done act's word at a time, and a refusal until it is closed", () => {
    render(<ToastRegion frame="rail" />);

    act(() => appToast("danger", TITLE));
    act(() => appToast("success", SET));
    act(() => appToast("success", COPY.shared.toast.done.upload));

    expect(screen.queryByText(SET)).toBeNull();
    expect(screen.getByText(COPY.shared.toast.done.upload)).toBeTruthy();
    expect(screen.getByText(TITLE)).toBeTruthy();
  });
});

// The harm: an act that partly happened told as done or as refused, the person left to think it did all or nothing.
describe("an act's answer as its toast", () => {
  it.each([
    ["done", { ok: true, value: undefined }, COPY.shared.state.agreed, "text-success"],
    [
      "partly done",
      { ok: true, value: undefined, note: COPY.shared.addressChange.previousStays, warn: true },
      COPY.shared.addressChange.previousStays,
      "text-warn",
    ],
    ["refused", { ok: false, reason: COPY.shared.failure.stale }, COPY.shared.failure.stale, "text-danger"],
  ] as const)("says %s in its own tone", (_case, answer, title, hue) => {
    render(<ToastRegion frame="rail" />);

    act(() => toastAnswer(answer, COPY.shared.state.agreed));

    const toast = screen.getByText(title).closest<HTMLElement>("[data-kit-focus='ring']");
    expect(toast?.querySelector(`.${hue}`)).toBeTruthy();
  });

  // The harm: a refusal, a partial outcome or a done act's note gone before its person read it, the toast being the one
  // place it is said; or a done word standing over the page.
  it.each([
    ["done", { ok: true, value: undefined }, COPY.shared.state.agreed, COPY.shared.state.agreed, false],
    ["done with a note", { ok: true, value: undefined, note: COPY.aufstellung.lockedLine }, SET, COPY.aufstellung.lockedLine, true],
    ["done as another act", { ok: true, value: undefined, done: COPY.shared.toast.done.decline }, SET, COPY.shared.toast.done.decline, false],
    ["refused", { ok: false, reason: COPY.shared.failure.stale }, COPY.shared.state.agreed, COPY.shared.failure.stale, true],
    // Its own done word, which only the warn tone keeps standing.
    ["partly done", { ok: true, value: undefined, warn: true }, COPY.shared.state.agreed, COPY.shared.state.agreed, true],
  ] as const)(
    "titles an answer %s, and keeps it until it is closed only where the page says it nowhere else",
    (_case, answer, done, title, stands) => {
      render(<ToastRegion frame="rail" />);
      act(() => toastAnswer(answer, done));
      expect(screen.getByText(title)).toBeTruthy();

      act(() => {
        vi.runAllTimers();
      });

      expect(screen.queryByText(title) !== null).toBe(stands);
    },
  );
});
