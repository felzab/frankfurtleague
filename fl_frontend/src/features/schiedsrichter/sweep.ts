import "server-only";

import { schiedsrichterSweepSchiedsrichter } from "@/core/generated/client/sdk";

/** One pass erasing the referee entries whose link lapsed unanswered, `open` the entries it could not erase. */
export async function runSchiedsrichterSweep() {
  const { erased, failed } = await schiedsrichterSweepSchiedsrichter();

  return { count: { schiedsrichter_erased: erased, schiedsrichter_failed: failed }, open: failed };
}
