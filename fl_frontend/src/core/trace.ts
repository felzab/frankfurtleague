export const TRACEPARENT_HEADER = "traceparent";

// Version `00` alone, and the whole header anchored: the edge mints this value, so anything else
// arriving here was written by a caller and is replaced rather than read.
const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/;

// W3C reserves both as "no trace" and "no parent", so honouring one would file every request that
// sent it under a single id.
const NO_TRACE = "0".repeat(32);
const NO_PARENT = "0".repeat(16);

/** The trace id a well-formed `traceparent` carries, or `undefined` where the caller must mint. */
export function readTraceparent(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;

  const [, traceId, parentId] = TRACEPARENT.exec(value) ?? [];
  return traceId === undefined || traceId === NO_TRACE || parentId === NO_PARENT ? undefined : traceId;
}

export function mintTraceId(): string {
  return crypto.randomUUID().replaceAll("-", "");
}

/**
 * The header for one outbound call: the edge's constant parent, since W3C requires one and the trace id alone joins the
 * hops, and the sampled flag always, so a collector never drops a trace a reader follows.
 */
export const formatTraceparent = (traceId: string): string => `00-${traceId}-0000000000000001-01`;
