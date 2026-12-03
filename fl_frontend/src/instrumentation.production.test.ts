import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HOUR_MS, MINUTE_MS, SECOND_MS } from "@/core/timeUnits";
import { memoryAdapterDouble, memoryStore, overriding, registerAuthDoubles } from "@/test-support/authDoubles";
import { networkFailure, refusal, serveBackend, serveHost } from "@/test-support/backend";
import { captureLog } from "@/test-support/stdoutCapture";

import type { FLOutboxHandout, FLOutboxResultResponse } from "@/core/generated/client/types";

/* Every pass here runs the seven real jobs and the real drain, the backend and the hosts they reach answered on the
   network: what a job did is what the backend saw it ask. */

/** A request as a line of what a pass sent: its method and its path. */
type Call = `${"GET" | "POST"} /${string}`;

/** What one request is answered with, handed the request. */
type Answer = (request: { search: URLSearchParams; body: unknown }) => unknown;

/** One pass of the pupils' deletion, the pupils it failed counted. */
const erasure = (spieler: number, { failed = 0 } = {}) => ({
  completed_saison_id: spieler === 0 ? null : "2526",
  spieler,
  saison_spieler: spieler,
  registrierungen: 0,
  skipped: 0,
  failed,
});

/** A Postausgang holding nothing to hand out. */
const NOTHING_HANDED_OUT = { lease: null, mails: [], abandoned: 0 };

/** One owed mail as the backend hands it out, which the drain sends. */
const OWED_MAIL: FLOutboxHandout = {
  id: "6890a1b2c3d4e5f607510001",
  to: "person@schule.de",
  data: { kind: "deletion_notice", saison_id: null },
  secret: null,
  token: null,
  attempt: 1,
};

/** A hand-out holding `OWED_MAIL`, under a lease the report names. */
const HANDING_OUT_ONE = { lease: "a-lease", mails: [OWED_MAIL], abandoned: 0 };

/** The backend's hand-outs in turn, each drain's claim taking the next; past the last, nothing to hand out. */
let handouts: unknown[] = [];

/** What every job meets on an idle day: nothing to act on, each answered as the contract shapes it. */
const IDLE: Readonly<Record<Call, Answer>> = {
  // The seasons' three calls, each walking every season itself.
  "POST /bewerbungen/sweep": () => ({ failed: 0 }),
  "POST /registrierungen/sweep": () => ({ failed: 0 }),
  "POST /saisons/sweep": () => ({ failed: 0 }),
  "POST /spielbestaetigungen/sweep": () => ({ closed: 0, asked: 0, reminded: 0, mails: 0, failed: 0 }),
  "POST /address_change/sweep": () => ({ removed: 0, effective: 0, discarded: 0, failed: 0 }),
  "GET /address_change/sweep/moves": () => ({ moves: [] }),
  "POST /schiedsrichter/sweep": () => ({ erased: 0, failed: 0 }),
  // The one account the store holds, which a record references.
  "POST /identity/references": () => ({ unreferenced: [] }),
  "POST /identity/erasure/sweep": () => erasure(0),
  "POST /grants/handover": () => ({ handed_over: 0 }),
  "POST /outbox/handout": () => handouts.shift() ?? NOTHING_HANDED_OUT,
  "POST /outbox/result": () => ({ outcome: "sent" }) satisfies FLOutboxResultResponse,
};

/** Each request's answer, by its method and path; a case replaces the ones it means, and a request none names fails it. */
let answers = new Map<string, Answer>();

const backend = serveBackend(({ method, path, search, body }) => answers.get(`${method} ${path}`)?.({ search, body }));

/** The monitor's address the boot reads, absent where a case sets none, as on every stack but production. */
let heartbeat: string | undefined;
const MONITOR = "https://uptime.example.invalid";
const HEARTBEAT = `${MONITOR}/api/v1/heartbeat/token`;

/** How the monitor answers a ping, which a case replaces. */
let monitor: () => unknown = () => new Response(null, { status: 200 });

/** Each ping, as the monitor received it. */
const pinged = serveHost(MONITOR, () => monitor());

// The provider's send, the drain's one way out: a deployment that mails, which no other stack is.
serveHost("https://api.resend.com", ({ method, url }) => (method === "POST" && url.pathname === "/emails" ? { id: "a-message" } : undefined));

/** The hold on the background jobs, and the deployment, which the boot reads: off and the mailing one unless a case says otherwise. */
const settings: Record<string, unknown> = {};

/** Each boot's connect of the sign-in store, which never opens: the boot must not wait on it. */
let storeConnects = 0;

/** Each index the boot's build asked the store for, as `<collection> <name>`. */
const indexesAsked: string[] = [];

/** What each index's build waits on before it settles: nothing, unless a case holds the build. */
let indexBuilt: Promise<void> = Promise.resolve();

const STORE = "__flSchedulerStore";
const store = memoryStore(STORE);

registerAuthDoubles({
  core: {
    // The environment's edge: the values a case varies, every other reader the real one over the run's secret files.
    config: overriding("@/core/config", {
      frontend_config: ({ frontend_config }) => Object.assign(settings, frontend_config, { APP_VERSION: "sha-1234567", APP_ENV: "production" }),
      heartbeatUrl: () => () => heartbeat,
      authResendKey: () => () => "fabricated-resend-not-a-credential",
    }),
    // The store client, the driver's edge: a production boot connects it and builds the store's indexes over it, and
    // the library reads its store through it.
    db: {
      signInStore: () => ({
        db: () => ({
          collection: (collection: string) => ({
            createIndex: async (_key: unknown, { name }: { name: string }) => {
              indexesAsked.push(`${collection} ${name}`);
              await indexBuilt;
              return name;
            },
          }),
        }),
      }),
      connectSignInStore: () => {
        storeConnects += 1;
        return new Promise<void>(() => undefined);
      },
    },
  },
  specifiers: { "@better-auth/mongo-adapter": memoryAdapterDouble(STORE) },
});
const log = captureLog();

const { register } = await import("./instrumentation");
const { auth } = await import("@/core/auth/library");
const { drainOutbox } = await import("@/core/mail");

const schedulerLines = () =>
  log
    .lines()
    .filter(({ message }) => message.startsWith("scheduler."))
    .map(({ level, message, fields }) => ({ level, message, fields }));

/** Every request one idle pass sends: each job's in the order they run, then the drain's claim. */
const EVERY_JOB: readonly Call[] = [
  "POST /bewerbungen/sweep",
  "POST /registrierungen/sweep",
  "POST /saisons/sweep",
  "POST /address_change/sweep",
  "GET /address_change/sweep/moves",
  "POST /schiedsrichter/sweep",
  "POST /identity/references",
  "POST /identity/erasure/sweep",
  "POST /spielbestaetigungen/sweep",
  "POST /grants/handover",
  "POST /outbox/handout",
];

/** Every request the backend saw since the case began. */
const sentNow = (): string[] => backend.sent.map(({ method, path }) => `${method} ${path}`);

/** What each job counts on an idle day, as the pass line names it. */
const IDLE_COUNTS = {
  saisons: { bewerbung_failed: 0, registrierung_failed: 0, saison_failed: 0 },
  "address-change": { address_change_removed: 0, address_change_effective: 0, address_change_discarded: 0, address_change_failed: 0 },
  schiedsrichter: { schiedsrichter_erased: 0, schiedsrichter_failed: 0 },
  account: { unreferenced: 0, deleted: 0, already_deleted: 0, failed: 0, passkeys_deleted: 0, passkeys_failed: 0 },
  erasure: { completed_saison_id: null, spieler: 0, saison_spieler: 0, registrierungen: 0, skipped: 0, failed: 0 },
  spielbestaetigungen: { closed: 0, asked: 0, reminded: 0, mails: 0, failed: 0 },
  grants: { handed_over: 0 },
};

/** What the drains counted, as the pass line names it. */
const drained = (counts: Partial<Record<"sent" | "abandoned", number>> = {}) => ({
  sent: 0,
  repeated: 0,
  abandoned: 0,
  held: 0,
  ignored: 0,
  ...counts,
});

beforeEach(async () => {
  answers = new Map(Object.entries(IDLE));
  handouts = [];
  heartbeat = undefined;
  settings["RESTORE_HOLD"] = "off";
  monitor = () => new Response(null, { status: 200 });
  for (const rows of Object.values(store)) rows.length = 0;
  // One account, so the account job has a store to judge and a read to send.
  const { adapter } = await auth.$context;
  await adapter.create({
    model: "user",
    data: { email: "konto@schule.de", emailVerified: true, name: "", createdAt: new Date(), updatedAt: new Date() },
  });
  vi.useFakeTimers({ toFake: ["setInterval", "setTimeout"] });
});

afterEach(() => void vi.useRealTimers());

/** One production boot, then each step, answering what the backend had been sent by the end of each. */
async function bootAndStep(steps: readonly number[]): Promise<string[][]> {
  const seen: string[][] = [];
  await register();
  for (const step of steps) {
    vi.advanceTimersByTime(step);
    // Every request a tick set off, to the backend and to every host, answered: the pass runs on the network alone.
    await backend.answered();
    seen.push(sentNow());
  }

  return seen;
}

/* The driver builds no topology of its own after a failed first connect, so a store down at the boot would refuse every
   sign-in until a restart: the boot starts the connect that retries, and serves without waiting on it. The index build
   is started beside it, and the boot waits on that neither, where a store that never answers would hold every page. */
it("starts the sign-in store's connect at a production boot without waiting on it", async () => {
  storeConnects = 0;
  indexesAsked.length = 0;
  let release = () => {};
  indexBuilt = new Promise<void>((resolve) => (release = resolve));
  try {
    await bootAndStep([]);

    expect(storeConnects).toBe(1);
    // The list's first index asked and not built, the rest waiting behind it, and the boot returned all the same.
    expect(indexesAsked).toStrictEqual(["session session_token_uidx"]);
  } finally {
    release();
    indexBuilt = Promise.resolve();
  }
});

describe("the one scheduler", () => {
  /* Nothing at the boot, where the backend may not answer yet after a deploy; the first pass a minute in, so a
     container recreated daily still runs one; then hourly. Every job each pass, the drain last, sending what they owed. */
  it("runs every job and then the drain a minute after a production boot, and again each hour", async () => {
    const seen = await bootAndStep([0, MINUTE_MS, HOUR_MS - MINUTE_MS - SECOND_MS, SECOND_MS]);

    expect(seen).toStrictEqual([[], EVERY_JOB, EVERY_JOB, [...EVERY_JOB, ...EVERY_JOB]]);
  });

  /* The hold stands while a restore or a change to a stored shape is under way, whose state a pass would act on first:
     after a restore, the pupils' deletion and mail to people not yet erased again. */
  it("arms nothing under the hold, and says so", async () => {
    settings["RESTORE_HOLD"] = "on";

    expect(await bootAndStep([MINUTE_MS, 3 * HOUR_MS])).toStrictEqual([[], []]);
    expect(backend.served, "a job reached the sign-in helpers' answers").toStrictEqual([]);
    expect(schedulerLines().map(({ message }) => message)).toStrictEqual(["scheduler.held"]);
  });

  /* A job that threw is a job that stopped, and the ones behind it still owe what they owe. The address changes' job
     throws where its call is refused. */
  it("runs every job behind one that threw, and names it on a line", async () => {
    answers.set("POST /address_change/sweep", () => refusal(undefined, { status: 503 }));

    const [seen] = await bootAndStep([MINUTE_MS]);

    expect(seen).toStrictEqual(EVERY_JOB.filter((call) => call !== "GET /address_change/sweep/moves"));
    // The job's name and the error's alone, and no error on the line: a failure on any job's path can carry an address.
    expect(
      log
        .lines()
        .filter(({ level }) => level === "ERROR")
        .map(({ message, fields, error }) => ({ message, fields, error })),
    ).toStrictEqual([
      { message: "scheduler.job_failed", fields: { job: "address-change", name: "APIBadStatusError", status: 503 }, error: undefined },
    ]);
  });

  /* A job making several calls answers their failures as one error. Logged as that error alone, the line carries no
     request, and nothing joins it to the backend's line naming the season each call stopped at. */
  it("names each failed call of a job on a line of its own, with its request", async () => {
    answers.set("POST /bewerbungen/sweep", () => refusal(undefined, { status: 503 }));
    answers.set("POST /saisons/sweep", () => refusal(undefined, { status: 500 }));

    await bootAndStep([MINUTE_MS]);

    expect(
      log
        .lines()
        .filter(({ level }) => level === "ERROR")
        .map(({ message, fields }) => ({ message, fields })),
    ).toStrictEqual([
      { message: "scheduler.job_failed", fields: { job: "saisons", name: "APIBadStatusError", status: 503 } },
      { message: "scheduler.job_failed", fields: { job: "saisons", name: "APIBadStatusError", status: 500 } },
    ]);
  });

  /* A pass slower than the hour would otherwise run beside itself over the same rows. */
  it("skips an hour that finds the pass still running, with one line", async () => {
    let release = () => {};
    let arrived = () => {};
    const held = new Promise<void>((resolve) => (arrived = resolve));
    // The pass's first call, held until the second hour has struck.
    answers.set("POST /bewerbungen/sweep", async () => {
      arrived();
      await new Promise<void>((resolve) => (release = resolve));
      return { failed: 0 };
    });
    await register();
    vi.advanceTimersByTime(MINUTE_MS);
    await held;

    vi.advanceTimersByTime(HOUR_MS);
    const second = sentNow();
    release();
    await backend.answered();

    expect(second, "the second hour started a pass beside the first").toStrictEqual(["POST /bewerbungen/sweep"]);
    expect(schedulerLines().map(({ message }) => message)).toStrictEqual(["scheduler.pass_skipped"]);
    expect(sentNow()).toStrictEqual(EVERY_JOB);
  });
});

describe("the pass's one line", () => {
  /* One line per pass where anything happened, every job's counts and every drain's in it, the drains a write started
     among them; a warning where the pass left anything owed, so a level above INFO still shows it. */
  it("writes one line counting every job and every drain since the last pass, a warning where one did not finish", async () => {
    answers.set("POST /spielbestaetigungen/sweep", () => ({
      closed: 1,
      asked: 2,
      reminded: 0,
      mails: 2,
      failed: 0,
    }));
    await register();
    // A write's drain inside the hour, as `afterResponse.ts :: drainSoon` runs it behind a response: one mail sent.
    handouts = [HANDING_OUT_ONE, NOTHING_HANDED_OUT, HANDING_OUT_ONE];
    await drainOutbox();
    // The pass's own drain sends the second.
    vi.advanceTimersByTime(MINUTE_MS);
    await backend.answered();

    answers = new Map(Object.entries(IDLE));
    answers.set("POST /identity/erasure/sweep", () => refusal(undefined, { status: 503 }));
    vi.advanceTimersByTime(HOUR_MS);
    await backend.answered();
    // A job that threw counts nothing on the line: what it did before the failure is in the backend's.
    const { erasure: _threw, ...everyOtherJob } = IDLE_COUNTS;

    expect(schedulerLines()).toStrictEqual([
      {
        level: "INFO",
        message: "scheduler.pass",
        fields: {
          ...IDLE_COUNTS,
          spielbestaetigungen: { closed: 1, asked: 2, reminded: 0, mails: 2, failed: 0 },
          outbox: drained({ sent: 2 }),
        },
      },
      { level: "ERROR", message: "scheduler.job_failed", fields: { job: "erasure", name: "APIBadStatusError", status: 503 } },
      {
        level: "WARNING",
        message: "scheduler.pass",
        fields: {
          ...everyOtherJob,
          outbox: drained(),
          failures: ["erasure failed"],
        },
      },
    ]);
  });
});

describe("the heartbeat after each pass", () => {
  /* The monitor alerts on a pass that did not ping and on one that pinged `/fail`, so what a pass left is the line an
     owner reads first: a job that threw, the deletions a job left, the mails the drain gave up. */
  it("pings the monitor after a pass that did all it owed, and `/fail` naming each job that did not", async () => {
    heartbeat = HEARTBEAT;
    await bootAndStep([MINUTE_MS]);

    answers.set("POST /address_change/sweep", () => refusal(undefined, { status: 503 }));
    answers.set("POST /schiedsrichter/sweep", () => ({ erased: 0, failed: 1 }));
    answers.set("POST /identity/erasure/sweep", () => erasure(4, { failed: 3 }));
    // The confirmations' call fails, as it does where a season failed after the backend walked every season.
    answers.set("POST /spielbestaetigungen/sweep", () => networkFailure());
    // Given up by a write's drain inside the hour, never the pass's own: the pass reports every drain's.
    handouts = [{ ...NOTHING_HANDED_OUT, abandoned: 2 }];
    await drainOutbox();
    vi.advanceTimersByTime(HOUR_MS);
    await backend.answered();

    expect(pinged.map(({ method, url, body }) => ({ url: url.href, method, body }))).toStrictEqual([
      { url: HEARTBEAT, method: "GET", body: undefined },
      {
        url: `${HEARTBEAT}/fail`,
        method: "POST",
        body: "address-change failed\nschiedsrichter left 1\nerasure left 3\nspielbestaetigungen failed\noutbox gave up 2",
      },
    ]);
  });

  /* The ping is the report, never part of the pass: a monitor that does not answer stops no later pass. */
  it("writes a line where the monitor did not answer, and runs the next pass all the same", async () => {
    heartbeat = HEARTBEAT;
    monitor = networkFailure;

    await bootAndStep([MINUTE_MS, HOUR_MS]);

    expect(sentNow()).toStrictEqual([...EVERY_JOB, ...EVERY_JOB]);
    expect(schedulerLines().map(({ message, fields }) => [message, fields])).toStrictEqual([
      ["scheduler.heartbeat_failed", { name: "TypeError" }],
      ["scheduler.heartbeat_failed", { name: "TypeError" }],
    ]);
  });
});
