import { describe, expect, it } from "vitest";

import { APINetworkError } from "@/core/errors";
import { networkFailure, serveBackend } from "@/test-support/backend";

import type { FLAddressChangeSweepResponse } from "@/core/generated/client/types";

const ANSWER: FLAddressChangeSweepResponse = { removed: 2, discarded: 0, effective: 1, failed: 1 };

const SWEEP = "/address_change/sweep";

let answer: FLAddressChangeSweepResponse | Response = ANSWER;

serveBackend(({ method, path }) => (method === "POST" && path === SWEEP ? answer : undefined));

const { runAddressChangeSweep } = await import("./sweep");

describe("the address changes' hourly pass", () => {
  it("answers what the call did, a change it could not end left open", async () => {
    answer = ANSWER;

    expect(await runAddressChangeSweep()).toStrictEqual({
      count: { address_change_removed: 2, address_change_effective: 1, address_change_discarded: 0, address_change_failed: 1 },
      open: 1,
    });
  });

  /* The scheduler names a job only where it rejects. */
  it("rejects where the call fails", async () => {
    answer = networkFailure();

    await expect(runAddressChangeSweep()).rejects.toThrow(APINetworkError);
  });
});
