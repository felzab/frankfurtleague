import "server-only";

import { bewerbungenSweepSaison, registrierungenSweepRegistrierungen, saisonsSweepSaisonRetention } from "@/core/generated/client/sdk";

/**
 * One pass of the seasons' three retention calls, each walking every season itself, each call apart: a throw in one
 * leaves the others' clocks running. The scheduler runs one pass at a time.
 *
 * Every reminder and notice the backend owed is the Postausgang's drain to send. Answers the rows each call passed over,
 * `open` their sum, and every call's failure as one `error` once every call has run; the backend's line names the season
 * a failure stopped.
 */
export async function runSaisonSweep() {
  const count = { bewerbung_failed: 0, registrierung_failed: 0, saison_failed: 0 };
  const error: unknown[] = [];
  // One after another and never in parallel: the sweep is on the clock of a day, and one slow call costs nothing.
  for (const [key, run] of [
    ["bewerbung_failed", bewerbungenSweepSaison],
    ["registrierung_failed", registrierungenSweepRegistrierungen],
    // The season rows' contact persons, fixture answers and match reports.
    ["saison_failed", saisonsSweepSaisonRetention],
  ] as const) {
    try {
      count[key] = (await run()).failed;
    } catch (failure) {
      error.push(failure);
    }
  }

  return {
    count,
    open: count.bewerbung_failed + count.registrierung_failed + count.saison_failed,
    error: error.length === 0 ? undefined : new AggregateError(error, `${String(error.length)} of the seasons' sweep calls failed.`),
  };
}
