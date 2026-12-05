import { toNextJsHandler } from "better-auth/next-js";

import { auth } from "@/core/auth/library";
import { runWithIncomingTrace } from "@/core/traceScope";

const handlers = toNextJsHandler(auth);

// Under the edge's trace, since the library's hooks call the backend and nothing else opens this request's scope: a
// call outside it is filed under a trace no edge line carries.
export const GET = (request: Request): Promise<Response> => runWithIncomingTrace(() => handlers.GET(request));
export const POST = (request: Request): Promise<Response> => runWithIncomingTrace(() => handlers.POST(request));
