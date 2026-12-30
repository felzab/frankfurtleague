import { describe, expect, it } from "vitest";

import { serveBackend } from "@/test-support/backend";

import type { FLSaisonRetentionResponse } from "@/core/generated/client/types";

/** The rows each call passes over. */
const PASSED_OVER: Readonly<Record<string, number>> = {
  "POST /bewerbungen/sweep": 7,
  "POST /registrierungen/sweep": 8,
  "POST /saisons/sweep": 4,
};

serveBackend(({ method, path }) => {
  const failed = PASSED_OVER[`${method} ${path}`];
  return failed === undefined ? undefined : ({ failed } satisfies FLSaisonRetentionResponse);
});

const { runSaisonSweep } = await import("./sweep");

describe("one pass of the seasons' job", () => {
  /* The heartbeat names the rows a pass left owed, so a call whose answer went uncounted would hide its rows behind a
     healthy pass. */
  it("leaves every row the calls passed over, each call counted", async () => {
    expect(await runSaisonSweep()).toStrictEqual({
      count: { bewerbung_failed: 7, registrierung_failed: 8, saison_failed: 4 },
      open: 19,
      error: undefined,
    });
  });
});
