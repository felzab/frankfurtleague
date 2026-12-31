import { after } from "next/server";

import { frontend_config } from "./config";
import { logger } from "./logging";
// A cycle, the drain sending through the client whose writes call `drainSoon`: each module reads the other's exports
// only when called, never as it loads.
import { drainOutbox } from "./mail/mail";
import { getRequestTraceId, runBehindTheResponse, runInBackground } from "./requestScope";
import { mintTraceId } from "./trace";

/**
 * Next's `after`, each callback under the one deadline the container's stop grace is measured against; a write it sends
 * clears no cache tag, so a cached page shows the change once its `minutes` lifetime lapses.
 */
export function afterTheResponse(work: () => Promise<void>): void {
  const traceId = getRequestTraceId() ?? mintTraceId();

  after(() => runBehindTheResponse(traceId, work));
}

/**
 * A background pass behind the response, so no request's 30-second cut ends it: each call it sends keeps its own bound,
 * and what a stop cuts waits for the hourly pass.
 */
export function passBehindTheResponse(pass: () => Promise<void>): void {
  const traceId = getRequestTraceId() ?? mintTraceId();

  after(() => runInBackground(traceId, pass));
}

/**
 * The Postausgang drained behind the response after every write, a drain a stop cuts leaving its rows to their lease.
 */
export function drainSoon(): void {
  // A restore's hold sends nothing, the owed mail waiting in the Postausgang for the first drain after it.
  if (frontend_config.RESTORE_HOLD === "on") return;

  passBehindTheResponse(drain);
}

async function drain(): Promise<void> {
  try {
    await drainOutbox();
  } catch (error) {
    // The name and the call's facts, never a mail: the hourly pass drains what this one left.
    logger.error("outbox.drain_failed", { failed: error });
  }
}
