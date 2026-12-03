import { beforeEach, describe, expect, it } from "vitest";

import { APINetworkError } from "@/core/errors";
import { networkFailure, serveBackend } from "@/test-support/backend";

import type { FLSaisonRetentionResponse } from "@/core/generated/client/types";

/** The three calls of the pass, in the order sent, each walking every season itself. */
const CALLS = ["POST /bewerbungen/sweep", "POST /registrierungen/sweep", "POST /saisons/sweep"];

/** Each request's answer, by its method and path; a request no entry names fails the case. */
let answers: Map<string, () => unknown>;

/** Every call answered, its passed-over rows as `passedOver` names them, and each call `fails` names failed on the network. */
function calls({ passedOver = {}, fails = [] }: { passedOver?: Record<string, number>; fails?: string[] } = {}): void {
  answers = new Map(CALLS.map((call) => [call, (): FLSaisonRetentionResponse => ({ failed: passedOver[call] ?? 0 })]));
  for (const failing of fails) answers.set(failing, networkFailure);
}

const backend = serveBackend(({ method, path }) => answers.get(`${method} ${path}`)?.());

const { runSaisonSweep } = await import("./sweep");

/** Every request in the order sent. */
const order = (): string[] => backend.sent.map(({ method, path }) => `${method} ${path}`);

beforeEach(() => {
  calls();
});

describe("one pass of the seasons' job", () => {
  /* What the heartbeat names: the rows a pass left owed, which only a sum over every call tells apart from a healthy
     pass. A call whose answer went uncounted would count none of its rows. */
  it("leaves every row the calls passed over, each call counted", async () => {
    calls({ passedOver: { "POST /bewerbungen/sweep": 7, "POST /registrierungen/sweep": 8, "POST /saisons/sweep": 4 } });

    expect(await runSaisonSweep()).toStrictEqual({
      count: { bewerbung_failed: 7, registrierung_failed: 8, saison_failed: 4 },
      open: 19,
      error: undefined,
    });
  });
});

describe("a call that fails", () => {
  /* Each call apart: a throw in the application's clocks skips no registration, whose rows hold a minor's name, address
     and birthdate. */
  it("runs every other call, and then fails", async () => {
    calls({ fails: ["POST /bewerbungen/sweep"] });

    const { error } = await runSaisonSweep();

    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors).toStrictEqual([expect.any(APINetworkError)]);
    expect(order()).toStrictEqual(CALLS);
  });
});
