import { vi } from "vitest";

/**
 * `AbortSignal.timeout` on the global `setTimeout`, so Vitest's fake timers drive it where Node's own runs on an internal
 * timer the fakes never reach, called after `vi.useFakeTimers` and taken back by `vi.restoreAllMocks`.
 */
export function timeoutSignalsOnFakeTimers(): void {
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
    // Node's own refuses a fraction, so a call bounded by one would never be sent.
    if (!Number.isInteger(ms)) throw new RangeError(`The value of "delay" is out of range: ${String(ms)}`);
    const controller = new AbortController();
    setTimeout(() => controller.abort(new DOMException("The operation was aborted due to timeout.", "TimeoutError")), ms);
    return controller.signal;
  });
}
