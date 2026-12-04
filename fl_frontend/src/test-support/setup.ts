import { AsyncLocalStorage } from "node:async_hooks";

import { beforeEach, vi } from "vitest";

import { serveTheNetwork } from "@/test-support/backend";
import { afterTasks } from "@/test-support/nextRequest";

// Before any test file's own code, so a request a file sends while it loads is answered too and none leaves this machine.
serveTheNetwork();

// `server-only` throws unless resolved under React's `react-server` condition, which Next's server build sets and a test
// never does, so it is empty here, as the server build gets it.
vi.mock("server-only", () => ({}));

// `connection()` and `after()` throw outside a request Next's server opens, so `connection()` resolves as inside every
// request and `after()` queues its work for the case to run, bound to the caller's async context as Next binds it.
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
