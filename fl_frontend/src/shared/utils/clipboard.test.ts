import { afterEach, describe, expect, it, vi } from "vitest";

import { copyTextToClipboard } from "./clipboard";

const handedOver: string[] = [];

const withClipboard = (clipboard: unknown): void => {
  vi.stubGlobal("navigator", { clipboard });
};

const RECORDER = {
  writeText: (text: string): Promise<void> => {
    handedOver.push(text);
    return Promise.resolve();
  },
};

afterEach(() => {
  handedOver.length = 0;
  vi.unstubAllGlobals();
});

describe("copyTextToClipboard", () => {
  it("hands the text over and reports the copy", async () => {
    withClipboard(RECORDER);

    expect(await copyTextToClipboard("Anna Schmidt")).toBe(true);
    expect(handedOver).toStrictEqual(["Anna Schmidt"]);
  });

  /* Rejected rather than answered, the caller shows no toast: the reader learns nothing of the failed copy. */
  it("reports no copy where the browser refuses the write", async () => {
    withClipboard({ writeText: (): Promise<void> => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError")) });

    expect(await copyTextToClipboard("Anna Schmidt")).toBe(false);
  });
});
