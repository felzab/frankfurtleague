import { afterAll, afterEach, aroundEach } from "vitest";

/**
 * Where the application's logger stands in a stack: a chunk is the logger's when the logger's own frame
 * wrote it, so a library's line, however it is shaped, passes on to the stream untouched.
 */
const LOGGER_FRAME = /[\\/]src[\\/]core[\\/]logging\.ts:\d+/;

/**
 * Whether the logger's frame stands right below the replaced `write`, the first frame `Error.captureStackTrace` keeps, so
 * that a chunk written by anything the logger calls is not the logger's.
 */
function writtenByTheLogger(write: typeof process.stdout.write): boolean {
  const call = new Error("the write's caller");
  Error.captureStackTrace(call, write);
  // The first line is the error's own; the frame below it is the caller's.
  return LOGGER_FRAME.test(call.stack?.split("\n")[1] ?? "");
}

type Write = (chunk: unknown, ...rest: unknown[]) => boolean;

/**
 * Replaces `process.stdout.write`, handing each of the logger's chunks to `read`, which throws into the logger's call on
 * one it cannot parse, and every other chunk, whatever its shape, to the stream untouched.
 */
function beginCapture(read: (raw: string) => void): { restore: () => void; passOn: Write } {
  // One copy bound to the stream, which passes a chunk on and goes back in place at the restore.
  const original = process.stdout.write.bind(process.stdout);
  const passOn = original as Write;

  const write = ((chunk: unknown, ...rest: unknown[]) => {
    if (!writtenByTheLogger(write)) return passOn(chunk, ...rest);
    read(String(chunk));
    return true;
  }) as typeof process.stdout.write;
  process.stdout.write = write;

  return {
    restore: () => {
      process.stdout.write = original;
    },
    passOn,
  };
}

/**
 * Every JSON document the logger writes while `run` runs, for a route handler or a backend call that writes its line
 * asynchronously.
 */
export async function documentsWrittenByAsync(run: () => Promise<unknown>): Promise<Record<string, unknown>[]> {
  const documents: Record<string, unknown>[] = [];
  const { restore } = beginCapture((raw) => {
    documents.push(JSON.parse(raw) as Record<string, unknown>);
  });
  try {
    await run();
  } finally {
    restore();
  }

  return documents;
}

/** One line the application's logger wrote, read back from its JSON document. */
export type LoggedLine = {
  readonly level: "INFO" | "WARNING" | "ERROR" | "CRITICAL";
  readonly message: string;
  /** The fields the call passed, without `trace_id` and `error`, which the document writes beside them. */
  readonly fields: Record<string, unknown>;
  /** The error's stack, scrubbed as written; its first line names the error and its message. */
  readonly stack: string | undefined;
  /** The line's trace, `SYSTEM` outside every request. */
  readonly traceId: string;
  /** The error as written, an `Error` as its name, message and stack and any other value as itself, scrubbed, or absent. */
  readonly error?: unknown;
  /** The chunk as written: what a case proving that a value never reached the stream searches. */
  readonly raw: string;
};

/** The JSON document the logger writes, its `timestamp` and `service` set aside. */
function readDocument(raw: string): LoggedLine {
  const {
    level,
    message,
    error,
    trace_id: traceId,
    timestamp: _timestamp,
    service: _service,
    ...fields
  } = JSON.parse(raw) as Record<string, unknown>;
  const stack = typeof error === "object" && error !== null && "stack" in error ? String(error.stack) : undefined;
  // The document holds no `undefined`: an `error` the call left out is a key the line does not carry.
  return {
    level: level as LoggedLine["level"],
    message: String(message),
    fields,
    stack,
    traceId: String(traceId),
    ...(error === undefined ? {} : { error }),
    raw,
  };
}

/**
 * Every line the application's logger really writes from this call to the end of the file, called at module level
 * before the subject's import, so a line written while the subject loads is caught too.
 */
export function captureLog(): { lines(): readonly LoggedLine[]; clear(): void } {
  const lines: LoggedLine[] = [];
  /** Whether a case's window is open, from the case's start to the capture's `afterEach`. */
  let inCase = false;
  const { restore, passOn } = beginCapture((raw) => {
    // A line outside every case's window, which no case may read, goes on to the reporter as well.
    if (!inCase) passOn(raw);
    lines.push(readDocument(raw));
  });

  // Ahead of every `beforeEach`, so a case reads its own hooks' lines and none of the case before it.
  aroundEach(async (runTest) => {
    lines.length = 0;
    inCase = true;
    await runTest();
  });
  // Vitest marks no point between a case's body and its first after-hook, so an `afterEach` registered after this call,
  // or inside a `describe`, writes inside the case's window.
  afterEach(() => {
    inCase = false;
  });
  afterAll(restore);

  return {
    lines: () => [...lines],
    clear: () => void (lines.length = 0),
  };
}
