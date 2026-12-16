import "server-only";

import { afterTheResponse } from "@/core/afterResponse";
import { frontend_config } from "@/core/config";
import { requestOf } from "@/core/errors";
import { spielbestaetigungenSweepSpielbestaetigungen } from "@/core/generated/client/sdk";
import { logger } from "@/core/logging";

/**
 * One pass over every running season's Spielbestätigungen, answering what it did and the rows it passed over owing no
 * deletion.
 */
export async function runSpielbestaetigungSweep() {
  return { count: await spielbestaetigungenSweepSpielbestaetigungen(), open: 0 };
}

/** The same pass behind an act's response, for a change its parties must hear of before the hourly one. */
export function sweepBehindTheResponse(): void {
  // A restore's hold confirms no fixture, so the first pass after it tells of the change.
  if (frontend_config.RESTORE_HOLD === "on") return;

  afterTheResponse(async () => {
    try {
      await runSpielbestaetigungSweep();
    } catch (failed) {
      // The name and the call's facts, never a person: the hourly pass does what this one left.
      logger.error("spielbestaetigungen.sweep_failed", undefined, {
        name: failed instanceof Error ? failed.name : "unknown",
        ...requestOf(failed),
      });
    }
  });
}
