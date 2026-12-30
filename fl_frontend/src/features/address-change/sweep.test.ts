import { describe, expect, it } from "vitest";

import { serveBackend } from "@/test-support/backend";

import type { FLAddressChangeSweepResponse } from "@/core/generated/client/types";

const ANSWER: FLAddressChangeSweepResponse = { removed: 2, discarded: 0, effective: 1, failed: 1 };

serveBackend(({ method, path }) => (method === "POST" && path === "/address_change/sweep" ? ANSWER : undefined));

const { runAddressChangeSweep } = await import("./sweep");

describe("the address changes' hourly pass", () => {
  it("answers what the call did, a change it could not end left open", async () => {
    expect(await runAddressChangeSweep()).toStrictEqual({
      count: { address_change_removed: 2, address_change_effective: 1, address_change_discarded: 0, address_change_failed: 1 },
      open: 1,
    });
  });
});
