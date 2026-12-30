import { toNextJsHandler } from "better-auth/next-js";

import { auth, BROWSER_PATHS } from "@/core/auth/library";
import { runWithIncomingTrace } from "@/core/traceScope";

const handlers = toNextJsHandler(auth);

/**
 * Asked of the address as the browser sent it, before any code of the library runs. Under the edge's trace, since the
 * library's hooks call the backend and a call outside this request's scope is filed under a trace no edge line carries.
 */
const answering =
  (method: "GET" | "POST") =>
  (request: Request): Promise<Response> | Response =>
    BROWSER_PATHS.has(new URL(request.url).pathname.slice("/api/auth".length))
      ? runWithIncomingTrace(() => handlers[method](request))
      : new Response("Not Found", { status: 404 });

export const GET = answering("GET");
export const POST = answering("POST");
