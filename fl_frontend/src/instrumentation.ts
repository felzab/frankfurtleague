import type { onRequestError as logRequestErrorImpl } from "./instrumentationNode";

/**
 * Not a re-export, which would drag the logger's `process.stdout` write into the Edge bundle; a conditional import is
 * Next's documented shape (https://nextjs.org/docs/app/guides/instrumentation).
 */
export async function onRequestError(...args: Parameters<typeof logRequestErrorImpl>) {
  if (process.env.NEXT_RUNTIME === "edge") return;

  const { onRequestError: logRequestError } = await import("./instrumentationNode");
  return logRequestError(...args);
}

/** This file stays in `src/`: from the root it builds but is never traced into the standalone output, and no hook runs. */
export async function register() {
  // Excludes Edge rather than requiring Node, of the two shapes Next's reference gives, so it also boots under the
  // suite, where nothing writes the variable.
  if (process.env.NEXT_RUNTIME === "edge") return;

  // Every Node API stays in that module: the Edge compile still reads this file, and flags one
  // spelled here even past the return above.
  const { registerOnNode } = await import("./instrumentationNode");
  await registerOnNode();
}
