import { loggedAt } from "./clock";
import { getRequestTraceId } from "./requestScope";

type Level = "INFO" | "WARNING" | "ERROR" | "CRITICAL";

export type LogMeta = Record<string, unknown>;

// An address as the backend's `ADDRESS` matches it, its last label opening with a letter to spare a stack frame's
// `.pnpm/<name>@<version>/`; sticky, each other run a branch of its own, so the scan never restarts inside a run.
const ADDRESS =
  /([\p{L}\p{N}_.!#$%&'*+/=?^`{|}~-]+@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.\p{L}[\p{L}\p{N}_-]*)|[\p{L}\p{N}_.!#$%&'*+/=?^`{|}~-]+|[^\p{L}\p{N}_.!#$%&'*+/=?^`{|}~-]+/guy;

/** An address as `[address]`, and a run that holds none as it stands. */
function addressScrubbed(run: string, address: string | undefined): string {
  return address === undefined ? run : "[address]";
}

/** Every string scrubbed of an address, and an error written as its name, message and stack. */
function scrubbed(_key: string, value: unknown): unknown {
  if (typeof value === "string") return value.replaceAll(ADDRESS, addressScrubbed);
  return value instanceof Error ? { name: value.name, message: value.message, stack: value.stack } : value;
}

function log(level: Level, message: string, { trace_id, error, ...fields }: LogMeta = {}): void {
  // `SYSTEM` outside every request, so a reader can rely on the key being there.
  const entry = {
    timestamp: loggedAt().toISOString(),
    level,
    service: "fl_frontend",
    trace_id: trace_id ?? getRequestTraceId() ?? "SYSTEM",
    message,
    ...fields,
    error,
  };

  // Straight to the stream, never through `console`, which Next patches to read its request storage.
  process.stdout.write(`${JSON.stringify(entry, scrubbed)}\n`);
}

export const logger = {
  info: (message: string, meta?: LogMeta) => log("INFO", message, meta),
  warn: (message: string, meta?: LogMeta) => log("WARNING", message, meta),
  error: (message: string, error?: unknown, meta?: LogMeta) => log("ERROR", message, { ...meta, error }),
  critical: (message: string, meta?: LogMeta) => log("CRITICAL", message, meta),
};
