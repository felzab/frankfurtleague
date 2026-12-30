// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";

import { appToast, toastAnswer, ToastRegion } from "./Toast";

const TITLE = COPY.shared.failure.unexpected;
/** An act's done word other than the answers' own. */
const SET = COPY.shared.toast.done.set;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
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

describe("an act's answer as its toast", () => {
  // The harm: an act that partly happened told as done or as refused; a word the page says nowhere else gone before its
  // person read it; or a done word standing over the page.
  it.each([
    ["done", { ok: true, value: undefined }, COPY.shared.state.agreed, COPY.shared.state.agreed, "text-success", false],
    [
      "done with a note",
      { ok: true, value: undefined, note: COPY.aufstellung.lockedLine },
      SET,
      COPY.aufstellung.lockedLine,
      "text-success",
      true,
    ],
    ["refused", { ok: false, reason: COPY.shared.failure.stale }, COPY.shared.state.agreed, COPY.shared.failure.stale, "text-danger", true],
    // Its own done word, which only the warn tone keeps standing.
    ["partly done", { ok: true, value: undefined, warn: true }, COPY.shared.state.agreed, COPY.shared.state.agreed, "text-warn", true],
  ] as const)(
    "titles an answer %s in its own tone, and keeps it until it is closed only where the page says it nowhere else",
    (_case, answer, done, title, hue, stands) => {
      render(<ToastRegion frame="rail" />);
      act(() => toastAnswer(answer, done));
      expect(screen.getByText(title).closest("[data-kit-focus='ring']")?.querySelector(`.${hue}`)).toBeTruthy();

      act(() => {
        vi.runAllTimers();
      });

      expect(screen.queryByText(title) !== null).toBe(stands);
    },
  );
});
