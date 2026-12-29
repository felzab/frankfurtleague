import "server-only";

import { identitySweepErasure } from "@/core/generated/client/sdk";

/**
 * One pass over the pupils due by the date, on the system tier, answering counts and never a person;
 * the squad pages stop naming them within the `minutes` lifetime their cached read keeps.
 */
export async function runErasureSweep() {
  const counts = await identitySweepErasure();

  return { count: counts, open: counts.failed };
}
