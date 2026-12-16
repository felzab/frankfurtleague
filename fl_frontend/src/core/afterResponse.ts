import { after } from "next/server";

import { frontend_config } from "./config";
import { requestOf } from "./errors";
import { logger } from "./logging";
// A cycle, the drain sending through the client whose writes call `drainSoon`: each module reads the other's exports
// only when called, never as it loads.
import { drainOutbox } from "./mail/mail";
import { getRequestTraceId, runBehindTheResponse, runInBackground } from "./requestScope";
import { mintTraceId } from "./trace";

/**
 * Next's `after`, the one way a request's own work is scheduled behind its response: a stopping server waits on every
 * pending callback, so each runs under the one deadline the container's stop grace is measured against. A write the
 * work sends clears nothing, since the action has answered and settled the site's cache tag before the work runs. The
 * one league write here is the pass over the Spielbestätigungen, and what it changes on a cached page is the staleness
 * `docs/decisions.md`, „cache“, accepts for a background pass.
 */
export function afterTheResponse(work: () => Promise<void>): void {
  const traceId = getRequestTraceId() ?? mintTraceId();

  after(() => runBehindTheResponse(traceId, work));
}

/**
 * The Postausgang drained behind the response after every write, as a background pass so no request's 30-second cut
 * ends a page of sends, each send bounded by its own and a drain a stop cuts leaving its rows to their lease.
 */
export function drainSoon(): void {
  // A restore's hold sends nothing, the owed mail waiting in the Postausgang for the first drain after it.
  if (frontend_config.RESTORE_HOLD === "on") return;

  const traceId = getRequestTraceId() ?? mintTraceId();
  after(() => runInBackground(traceId, drain));
}

async function drain(): Promise<void> {
  try {
    await drainOutbox();
  } catch (error) {
    // The name and the call's facts, never a mail: the hourly pass drains what this one left.
    logger.error("outbox.drain_failed", undefined, { name: error instanceof Error ? error.name : undefined, ...requestOf(error) });
  }
}
