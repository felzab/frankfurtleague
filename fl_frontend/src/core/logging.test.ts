import { readFileSync } from "node:fs";
import path from "node:path";

import { MongoServerError } from "mongodb";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { documentsWrittenByAsync } from "@/test-support/stdoutCapture";

import { logger } from "./logging";
import { runWithRequestScope } from "./requestScope";

const ADDRESS = "vorstand@example.org";

const TRACE = "c".repeat(32);

/** One table both formatters run, the backend's suite holding the API's half. */
const LOG_ADDRESSES = z
  .array(z.object({ case: z.string(), text: z.string(), scrubbed: z.string() }))
  .parse(
    JSON.parse(
      readFileSync(path.resolve(import.meta.dirname, "..", "..", "..", "fl_backend", "tests", "shared", "log_addresses.json"), "utf8"),
    ),
  );

describe("logger", () => {
  it("writes of what was thrown its class alone, and no address a field quoted", async () => {
    const duplicate = new MongoServerError({
      message: `E11000 duplicate key error collection: auth.user index: user_email_uidx dup key: { email: "${ADDRESS}" }`,
      code: 11000,
      keyValue: { email: ADDRESS },
    });

    const [line] = await documentsWrittenByAsync(() => Promise.resolve(logger.error("auth.crash", { failed: duplicate, recipient: ADDRESS })));

    expect(JSON.stringify(line)).not.toContain(ADDRESS);
    expect(line).toMatchObject({ name: "MongoServerError", recipient: "[address]" });
    expect(JSON.stringify(line)).not.toContain("E11000");
  });

  for (const row of LOG_ADDRESSES) {
    it(`scrubs ${row.case} as the table records, in the message and a field`, async () => {
      const [line] = await documentsWrittenByAsync(() => Promise.resolve(logger.error(row.text, { quoted: [{ text: row.text }] })));

      expect(line).toMatchObject({
        message: row.scrubbed,
        quoted: [{ text: row.scrubbed }],
      });
    });
  }

  // The trace is what joins a line to the edge's and the backend's for the same request.
  it("writes the request's trace inside a scope, and SYSTEM outside one", async () => {
    const lines = await documentsWrittenByAsync(async () => {
      await runWithRequestScope({ traceId: TRACE }, () => Promise.resolve(logger.info("auth.signed_in")));
      logger.info("system.started");
    });

    expect(lines.map(({ trace_id }) => trace_id)).toStrictEqual([TRACE, "SYSTEM"]);
  });

  // A render crash is logged while the route's prerender still runs, where Next takes reading the clock through
  // `Date` for an unstable value and prints its own error beside the line.
  it("stamps its line without reading the clock through Date, as a prerender requires", async () => {
    const Clock = Date;
    class PrerenderDate extends Clock {
      constructor(value?: string | number | Date) {
        if (value === undefined) throw new Error("`new Date()` read the clock");
        super(value);
      }
      static override now(): number {
        throw new Error("`Date.now()` read the clock");
      }
    }

    const [line] = await documentsWrittenByAsync(() => {
      // Stubbed for the synchronous call alone, so the runner's own clock reads stay untouched.
      vi.stubGlobal("Date", PrerenderDate);
      try {
        logger.error("system.request_crashed");
      } finally {
        vi.unstubAllGlobals();
      }
      return Promise.resolve();
    });

    expect(line).toMatchObject({ timestamp: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/) as unknown });
  });
});
