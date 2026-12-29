import { loggedAt } from "./clock";
import { requestOf } from "./errors";
import { getRequestTraceId } from "./requestScope";

type Level = "INFO" | "WARNING" | "ERROR" | "CRITICAL";

/** `failed` is whatever was thrown, written by its class and its request alone: its message routinely quotes an address. */
export type LogMeta = Record<string, unknown> & { failed?: unknown };

// An address as the backend's `ADDRESS` matches it, its last label opening with a letter to spare a stack frame's
// `.pnpm/<name>@<version>/`; sticky, each other run and character a branch, so no scan restarts in a run or stops.
const ADDRESS =
  /([\p{L}\p{N}_.!#$%&'*+/=?^`{|}~-]+@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.\p{L}[\p{L}\p{N}_-]*)|[\p{L}\p{N}_.!#$%&'*+/=?^`{|}~-]+|[^]/guy;

/** An address as `[address]`, and a run that holds none as it stands. */
function addressScrubbed(run: string, address: string | undefined): string {
  return address === undefined ? run : "[address]";
}

/** Every string scrubbed of an address. */
const scrubbed = (_key: string, value: unknown): unknown => (typeof value === "string" ? value.replaceAll(ADDRESS, addressScrubbed) : value);

const failureOf = (failed: unknown): Record<string, unknown> => ({
  name: failed instanceof Error ? failed.name : "unknown",
  ...requestOf(failed),
});

function log(level: Level, message: string, { failed, ...meta }: LogMeta = {}): void {
  const { trace_id, ...fields } = { ...(failed === undefined ? {} : failureOf(failed)), ...meta };
  // `SYSTEM` outside every request, so a reader can rely on the key being there.
  const entry = {
    timestamp: loggedAt().toISOString(),
    level,
    service: "fl_frontend",
    trace_id: trace_id ?? getRequestTraceId() ?? "SYSTEM",
    message,
    ...fields,
  };

  // Straight to the stream, never through `console`, which Next patches to read its request storage.
  process.stdout.write(`${JSON.stringify(entry, scrubbed)}\n`);
}

export const logger = {
  info: (message: string, meta?: LogMeta) => log("INFO", message, meta),
  warn: (message: string, meta?: LogMeta) => log("WARNING", message, meta),
  error: (message: string, meta?: LogMeta) => log("ERROR", message, meta),
  critical: (message: string, meta?: LogMeta) => log("CRITICAL", message, meta),
};
