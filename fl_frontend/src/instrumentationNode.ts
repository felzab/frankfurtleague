import { BootRefusal } from "./core/bootRefusal";
import { logger } from "./core/logging";
import { readTraceparent, TRACEPARENT_HEADER } from "./core/trace";
import { armScheduler, loadJobs } from "./scheduler";

import type { Instrumentation } from "next";

// Apart from a fault's 1, so `docker compose ps` tells a host's bad file from a crash: `Restarting (3)`.
const REFUSED = 3;

export async function registerOnNode() {
  // Importing it is the boot's gate, each refusal writing its own CRITICAL line; taken apart where it loads, since the
  // whole namespace would carry every secret's reader.
  const { frontend_config, heartbeatUrl } = await import("./core/config").catch((refusal: unknown) => {
    // Next serves on past a throwing hook, every page a 500, where a restart notices only a dead container; the empty
    // write's callback runs once the CRITICAL line has left.
    process.exitCode = refusal instanceof BootRefusal ? REFUSED : 1;
    process.stdout.write("", () => process.exit());
    throw refusal;
  });

  // The one line per start that says which build runs: the log driver records no image version of its own.
  logger.info("system.started", { version: frontend_config.APP_VERSION ?? null });

  // The hold arms nothing, and says so: the heartbeat then misses its pings.
  if (frontend_config.RESTORE_HOLD === "on") logger.warn("scheduler.held");
  else armScheduler(await loadJobs(), heartbeatUrl());

  const { ticketsConnected } = await import("./core/tickets/shop");
  // An address nobody can sell at without the key, so said once a start: the pages stay silent about tickets either way.
  if (frontend_config.STUBPUNCH_URL !== undefined && !ticketsConnected()) logger.warn("tickets.key_missing");

  // Unawaited, both: Next serves nothing until this hook returns, and the public pages serve without the sign-in
  // store and its indexes, where an outage of the store would otherwise hold every page.
  const [{ connectSignInStore }, { buildAuthIndexes }] = await Promise.all([import("./core/db"), import("./core/authIndexes")]);
  void connectSignInStore();
  void buildAuthIndexes();
}

/** An error and the fields this line reads where it carries them: a call error's trace and status, Next's digest. */
type Thrown = Error & { traceId?: unknown; statusCode?: unknown; digest?: unknown };

const stringOf = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);

// Whatever the server threw arrives here, `undefined` included, so it is narrowed before any field is read: a throw of
// this hook's own reaches Next's plain-text report, and the line joining the crash to its request is lost.
export const onRequestError: Instrumentation.onRequestError = (err, request, context) => {
  const failed: Thrown | undefined = err instanceof Error ? err : undefined;

  // Two different jobs: `trace_id` names the page request that failed, `fetch_trace_id` the
  // outbound call -- distinct whenever the fetch ran as a cache fill.
  const raw = request.headers[TRACEPARENT_HEADER];
  const requestId = readTraceparent(Array.isArray(raw) ? raw[0] : raw);
  const fetchId = stringOf(failed?.traceId);

  // The name and the join keys, never the stack: Next prints the error itself beside this hook.
  logger.error("system.request_crashed", {
    name: failed?.name ?? "unknown",
    trace_id: requestId,
    fetch_trace_id: fetchId !== requestId ? fetchId : undefined,
    // Set on the error, never on the context: the key joining this line to the error Next prints beside it.
    digest: stringOf(failed?.digest),
    route: context.routePath,
    route_type: context.routeType,
    render_source: context.renderSource,
    revalidate_reason: context.revalidateReason,
    // The failing call's own status, and none where it carries none: Next hands this hook no response
    // status, so a default here would be a figure nothing answered.
    status: typeof failed?.statusCode === "number" ? failed.statusCode : undefined,
  });
};
