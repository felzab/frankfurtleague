import { prerender } from "react-dom/static";

import type { ReactNode } from "react";

/**
 * `tree` as the server sends it once every read has landed, `progressiveChunkSize` lifted since React moves a boundary
 * past it into place by a script, which a parse into an element never runs.
 */
export async function drawnOnServer(tree: ReactNode): Promise<HTMLElement> {
  const { prelude } = await prerender(tree, { progressiveChunkSize: Number.MAX_SAFE_INTEGER });
  const page = document.createElement("div");
  page.innerHTML = await new Response(prelude).text();
  return page;
}
