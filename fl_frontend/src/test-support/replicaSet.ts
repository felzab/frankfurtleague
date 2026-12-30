import { readFileSync } from "node:fs";
import path from "node:path";

import { MongoDBContainer } from "@testcontainers/mongodb";
import { afterAll } from "vitest";

import type { StartedMongoDBContainer } from "@testcontainers/mongodb";

const messageOf = (failure: unknown): string => (failure instanceof Error ? failure.message : String(failure));

/**
 * Every client that dials the container itself polls, as the backend's tier does, since on Windows a streaming monitor's close
 * reuses its port at once and WSL's loopback relay then stalls a connect under load.
 */
export const replicaSetUrl = (mongod: StartedMongoDBContainer): string =>
  `${mongod.getConnectionString()}/?directConnection=true&serverMonitoringMode=poll`;

/**
 * Last opened first, so a client closes before the relay it dials through, and each runs whatever the one before did, so
 * one that would not close still leaves the container to stop.
 */
async function closeInTurn(closes: readonly (() => Promise<unknown>)[]): Promise<void> {
  const failures: unknown[] = [];
  for (const close of closes.toReversed()) {
    try {
      await close();
    } catch (failure) {
      failures.push(failure);
    }
  }

  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, failures.map(messageOf).join("\n"));
}

/** A db suite's replica set, and where the suite hands the close of each client it opens on it. */
export type ReplicaSet = { mongod: StartedMongoDBContainer; closing: (close: () => Promise<unknown>) => void };

/** testcontainers' own bound, which reaches the replica set's health check and nothing before it. */
const HEALTHY_WITHIN_MS = 60_000;

/**
 * The whole start's, image pull included, since every db file awaits the start at module level where no Vitest bound
 * reaches, set past the health check's so a stalled check ends on testcontainers' own error.
 */
const STARTED_WITHIN_MS = HEALTHY_WITHIN_MS + 40_000;

/**
 * `work` as it settles, or a failure saying `overdue` once `withinMs` has passed, for a wait that would otherwise end on
 * no bound at all or on Vitest's, which names the hook it stands in rather than the step.
 */
async function settledWithin<T>(work: Promise<T>, withinMs: number, overdue: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(overdue));
    }, withinMs);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

// What a timer firing late on a loaded machine adds to a bound.
const LATENESS_MS = 2000;

/**
 * The most a visitor waits on one stage, which the store module gives every stage alike, never read off the client, where
 * a removed option reads as the driver's 30 s or as none, and so would the bound.
 */
export const STAGE_BOUND = 3000;

/**
 * What `run` settled with, its failure included, or the case fails at its bound, since an operation whose bound is gone
 * never ends while the server's heartbeats still pass the relay.
 */
export const endedWithin = (bound: number, what: string, run: () => Promise<unknown>): Promise<unknown> =>
  settledWithin(
    run().catch((error: unknown) => error),
    bound + LATENESS_MS,
    `${what} had not settled ${String(bound + LATENESS_MS)} ms in`,
  );

const LOCAL_STACK = path.resolve(import.meta.dirname, "..", "..", "..", "docker-compose.local.yml");

/**
 * The local stack's server, off the image line Dependabot moves, read as a line since no YAML parser is a dependency of
 * ours, a second mongo image or a reshaped line throwing rather than starting a server nothing names.
 */
function localStackMongo(): string {
  const images = [...readFileSync(LOCAL_STACK, "utf8").matchAll(/^ {4}image: (mongo:\S+)$/gm)].map((line) => line[1]);
  const [image] = images;
  if (images.length !== 1 || image === undefined) {
    throw new Error(
      `${LOCAL_STACK} names the mongo image ${JSON.stringify(images)}, where this reader takes exactly one \`    image: mongo:…\` line`,
    );
  }
  return image;
}

/** A db suite's one way to a replica set: started, and stopped once the file's cases have run. */
export async function startReplicaSet(): Promise<ReplicaSet> {
  const closes: (() => Promise<unknown>)[] = [];
  // A race beside the library's bound rather than instead of it: `withStartupTimeout` waits on the
  // health check alone, and the Docker calls before it (the pull, the create, the start) carry none.
  const mongod = await settledWithin(
    new MongoDBContainer(localStackMongo())
      // In memory, as the backend's tier keeps its data, since on the Docker VM's disk under the whole gate's load one
      // journaled write took 3.6 to 4.9 s, past the sign-in store's three-second bound.
      // Sized, since an unsized tmpfs takes half the host's memory, and a file's cases write kilobytes, far under it.
      .withTmpFs({ "/data/db": "size=1g" })
      .withStartupTimeout(HEALTHY_WITHIN_MS)
      .start(),
    STARTED_WITHIN_MS,
    `this file's replica set did not start within ${String(STARTED_WITHIN_MS / 1000)} s: read Docker's state, then the image pull`,
  );

  // Registered last, since a file failing while it loads runs no hook and leaves its container to testcontainers' reaper,
  // and first in the list, so the container stops after every client.
  afterAll(() => closeInTurn([() => mongod.stop(), ...closes]));

  return { mongod, closing: (close) => void closes.push(close) };
}
