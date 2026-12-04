import { AsyncLocalStorage } from "node:async_hooks";

import { beforeEach, vi } from "vitest";

import { serveTheNetwork } from "@/test-support/backend";
import { afterTasks } from "@/test-support/nextRequest";

// Before any test file's own code, so no request of a file is sent past this machine: a request no case answers fails
// the case it was sent in (`fl_frontend/src/test-support/backend.ts`).
serveTheNetwork();

// `server-only` throws unless the bundler resolves it under React's `react-server` condition, which
// Next's server build sets and a test never does. Empty here, as the server build gets it.
vi.mock("server-only", () => ({}));

// `connection()` and `after()` throw outside the request Next's server opens around a render or an action, which no
// test runs inside. `connection()` resolves here, as it resolves inside every request, and `after()` queues its work
// for the case to run once its answer is in, bound to the caller's async context as Next binds it.
vi.mock("next/server", async (importOriginal) => {
  const { afterTasks: queue } = await import("@/test-support/nextRequest");
  return {
    ...(await importOriginal<object>()),
    connection: () => Promise.resolve(),
    after: (task: () => unknown) => void queue.push(AsyncLocalStorage.bind(task)),
  };
});

// Work an earlier case queued never runs in the next one.
beforeEach(() => {
  afterTasks.length = 0;
});
