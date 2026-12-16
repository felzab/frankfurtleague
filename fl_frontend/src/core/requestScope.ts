import { AsyncLocalStorage } from "node:async_hooks";

import { cache } from "react";

import type { AdminJudgement } from "./auth/guards";
import type { AuthFactor } from "./auth/sessionStamps";

// Under nginx's default `proxy_read_timeout` of 60 s by the proxy's session reads before this scope opens; nginx times
// each gap between reads, and Next streams an action's re-render in chunks after it returns.
export const REQUEST_DEADLINE_MS = 30000;

/**
 * As long as a request's own, counted from when `runBehindTheResponse` starts: its work is a request's half
 * moved behind the answer, sending the same calls. A stopping container waits out both.
 */
const AFTER_RESPONSE_DEADLINE_MS = REQUEST_DEADLINE_MS;

/** Which guard recorded the actor: the administrator's, or a person's. */
export type ActorLane = "admin" | "person";

/**
 * Who the request acts for, as a backend call states them beside the admin key: the folded address, when its
 * session was made in whole seconds, and by which factor.
 */
export type RequestActor = { readonly email: string; readonly lane: ActorLane; readonly authTime: number; readonly factor: AuthFactor };

interface RequestScope {
  traceId: string;
  // Absent on a public read, and on an admin one until its session resolves.
  actor?: RequestActor;
  // On `performance.now()`'s clock rather than `Date.now()`'s, which a wall-clock step moves.
  deadlineAt: number;
  // The writes sent that may stand, counted as sent and taken back once refused, by which the action builder clears the
  // cache tag, where an action declaring its writes would repeat what each call already says.
  standing: { writes: number };
  // The administrator's guard's judgement of this request, once it has judged.
  adminJudgement?: Promise<AdminJudgement>;
  // Set on a background pass's scope, whose writes the pass drains itself, never behind a response it has not got.
  background: boolean;
  // Set on an action's dry run, which passed no touch, so no write may leave it (`recordWriteSent`).
  dryRun?: true;
}

const storage = new AsyncLocalStorage<RequestScope>();

// React's per-request memo, since a page's reads each open a scope with no render-wide entry; outside a render it
// memoizes nothing, so an action's or route handler's outermost scope starts its request.
const scopeOfThisRender = cache((): { scope?: RequestScope } => ({}));

export function runWithRequestScope<T>(scope: Pick<RequestScope, "traceId">, fn: () => Promise<T>): Promise<T> {
  // One request, one scope: a slice's read opens one inside the action awaiting it, and a scope of its
  // own there would restart the deadline and drop the actor the guard recorded.
  if (storage.getStore() !== undefined) return fn();

  const render = scopeOfThisRender();
  render.scope ??= {
    ...scope,
    deadlineAt: performance.now() + REQUEST_DEADLINE_MS,
    standing: { writes: 0 },
    background: false,
  };

  return storage.run(render.scope, fn);
}

/**
 * `judge` run once per request scope, as React's `cache` keeps nothing in a server action or a route handler; the
 * render after an action opens a scope of its own and judges again.
 */
export function judgedOncePerRequest(judge: () => Promise<AdminJudgement>): Promise<AdminJudgement> {
  const store = storage.getStore();
  if (store === undefined) return judge();

  store.adminJudgement ??= judge();
  return store.adminJudgement;
}

/**
 * Runs `work` behind a response, under a deadline of its own from `AFTER_RESPONSE_DEADLINE_MS`: the request's
 * would leave it only what the request did not use. It keeps the trace, no actor.
 */
export function runBehindTheResponse(traceId: string, work: () => Promise<void>): Promise<void> {
  const scope: RequestScope = {
    traceId,
    deadlineAt: performance.now() + AFTER_RESPONSE_DEADLINE_MS,
    standing: { writes: 0 },
    background: false,
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Settled at the deadline whatever the work still awaits, since a stopping server waits on this promise, not the
  // work, and a sign-in store call is bounded by its own client and never by this scope.
  const cut = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, AFTER_RESPONSE_DEADLINE_MS);
  });

  return Promise.race([storage.run(scope, work), cut]).finally(() => clearTimeout(timer));
}

/**
 * No deadline: each call the pass sends keeps its own bound, and a pass a stopping container cuts leaves what it held to
 * the next. Its writes drain nothing behind a response, since the pass drains its own.
 */
export function runInBackground<T>(traceId: string, pass: () => Promise<T>): Promise<T> {
  const scope: RequestScope = {
    traceId,
    deadlineAt: Infinity,
    standing: { writes: 0 },
    background: true,
  };

  return storage.run(scope, pass);
}

export function inBackground(): boolean {
  return storage.getStore()?.background === true;
}

/** What is left of the request's deadline: unbounded outside a scope, where a cache fill and a timer's pass run. */
function requestTimeLeft(): number {
  const store = storage.getStore();

  return store === undefined ? Infinity : store.deadlineAt - performance.now();
}

/**
 * The nearer of the call's own bound and the request's deadline, aborting with a `TimeoutError` as `AbortSignal.timeout`
 * does; one timer of the nearer bound is the signal `AbortSignal.any` would make of the two.
 */
export function boundCall(ownBoundMs: number): AbortSignal {
  const store = storage.getStore();
  const left = requestTimeLeft();

  if (store !== undefined && left <= 0) return AbortSignal.abort(new DOMException("The request's deadline had passed.", "TimeoutError"));

  return AbortSignal.timeout(store === undefined || ownBoundMs <= left ? ownBoundMs : Math.floor(left));
}

/**
 * Standing until its own answer refuses it, since one never answered may still have landed. The sign-in store's own
 * client records nothing: its writes move nothing a cached read serves, and an action changing it calls `refresh()`.
 */
export function recordWriteSent(): () => void {
  const store = storage.getStore();
  if (store === undefined) return () => undefined;
  if (store.dryRun === true) throw new Error("An action's dry run sent a backend write.");

  store.standing.writes += 1;
  return () => {
    store.standing.writes -= 1;
  };
}

/**
 * Marks this request as an action's dry run, which passed no touch: a body that ignores its `dryRun` then fails before
 * its backend write leaves, rather than writing untouched. A no-op outside a scope, where no action runs.
 */
export function markDryRun(): void {
  const store = storage.getStore();
  if (store !== undefined) store.dryRun = true;
}

/** Whether a write this request sent may stand: sent, and not refused by its own answer. `false` outside a scope. */
export function requestWriteMayStand(): boolean {
  return (storage.getStore()?.standing.writes ?? 0) > 0;
}

export function getRequestTraceId(): string | undefined {
  return storage.getStore()?.traceId;
}

export function getRequestActor(): RequestActor | undefined {
  return storage.getStore()?.actor;
}

// Mutates the live store: the session resolves after the scope is entered, and `run()` seeds at
// entry alone. A no-op outside a scope.
export function setRequestActor(actor: RequestActor): void {
  const store = storage.getStore();
  if (!store) return;

  // A second guard on one request is a programming error, whichever landed last naming every write's actor; compared by
  // who and which lane, never the sign-in time or factor, which each guard reads off the one session.
  if (store.actor !== undefined && (store.actor.email !== actor.email || store.actor.lane !== actor.lane)) {
    throw new Error("A second actor was set on one request scope.");
  }

  // The first actor stands: a guard answering from its memo hands back the one it already built.
  store.actor ??= actor;
}
