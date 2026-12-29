import "server-only";

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import { symmetricDecrypt } from "better-auth/crypto";

import { KONTAKT_EMAIL } from "../brand";
import { now } from "../clock";
import { authResendKey, authSecret, frontend_config } from "../config";
import { COPY } from "../copy/shared";
import { isOneBareMailbox } from "../emailAddress";
import { APINetworkError, MailSendError } from "../errors";
import { outboxPostHandout, outboxPostResult } from "../generated/client/sdk";
import { OutboxPostResultBody } from "../generated/zod/inputs";
import { logger } from "../logging";
import { boundCall, getRequestTraceId } from "../requestScope";
import { mintTraceId } from "../trace";
import { renderMail } from "./emailShell";
import { mailFor, OUTBOX_TAG } from "./mailKinds";

import type {
  FLMailTimeoutMs,
  FLOutboxHandout,
  FLOutboxResultKind,
  FLOutboxResultOutcome,
  FLOutboxResultPayload,
} from "../generated/client/types";
import type { MailSender } from "./emailShell";

const MAIL_ENDPOINT = "https://api.resend.com/emails";

// Each address needs its sender alignment at the provider, and a mailbox in the league's Workspace so that a reply sent
// to it arrives.
const SENDER_ADDRESSES: Readonly<Record<MailSender, string>> = {
  signIn: "anmeldung@frankfurtleague.de",
  league: "liga@frankfurtleague.de",
};

/** Every sender under the league's name, which needs no quoting: it holds no comma, quote or angle bracket. */
function senderRow(sender: MailSender): string {
  return `${COPY.brand.name} <${SENDER_ADDRESSES[sender]}>`;
}

/** Every reply reaches the league's mailbox, whichever address sent the mail. */
const REPLY_TO = KONTAKT_EMAIL;

// Bounds the whole call: a per-attempt budget would multiply by the
// attempts below, and the backend's lease on a page of sends, its `LEASE_DURATION`, is counted from both.
const MAIL_TIMEOUT_MS = 15000 satisfies FLMailTimeoutMs;

/** Three, because the provider's own transient set is a rate limit or a blip and neither clears on the instant. */
const MAIL_ATTEMPTS = 3;

/** Long enough for a per-second rate limit to refill, short enough that three attempts stay inside the budget. */
const MAIL_RETRY_DELAY_MS = 400;

// `.gitignore` and `.prettierignore` both hold `.tmp-*/`, and a name outside that pattern is one git
// offers to commit -- with a sign-in code, a bearer credential, inside it.
const MAIL_SINK_DIR = ".tmp-mail";

interface OutboundMail {
  to: string;
  subject: string;
  html: string;
  text: string;
  sender: MailSender;
  /**
   * Rides the send and comes back on every delivery event about it, which is what routes one back to
   * the row it was sent from. Each name and value must be ASCII letters, digits, `_` or `-`.
   */
  tags: Readonly<Record<typeof OUTBOX_TAG, string>>;
  /**
   * Collapses a repeat of the same send inside the provider's 24-hour window, answering the original
   * id rather than sending again. A key reused with a different body is refused rather than ignored.
   */
  idempotencyKey: string;
}

/** The errno token where a failure carries one — `EEXIST`, `EACCES` — and nothing else. */
function errnoCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" ? error.code : undefined;
}

/**
 * The moment first, so the names sort into the order the messages were written, and Windows takes no colon in a file
 * name; then the Postausgang row the message was sent from.
 */
function sinkFileStem(rowId: string, at: Date): string {
  return `${at.toISOString().replaceAll(":", "-")}-${rowId}`;
}

/** A comment terminator and nothing else: the rest of the text part has to survive byte for byte. */
function forComment(value: string): string {
  return value.replaceAll("-->", "--&gt;").replaceAll("--!>", "--!&gt;");
}

function sinkDocument({ to, subject, html, text, sender, tags }: OutboundMail, traceId: string): string {
  const pairs = Object.entries(tags).map(([name, value]) => `${name}=${value}`);
  const header = [
    `From: ${senderRow(sender)}`,
    `Reply-To: ${REPLY_TO}`,
    `To: ${to}`,
    `Subject: ${subject}`,
    ...(pairs.length === 0 ? [] : [`Tags: ${pairs.join("; ")}`]),
    `Trace: ${traceId}`,
    "",
    text,
  ];

  // Ahead of the message rather than around it: a browser hoists markup written before `<html>` into
  // the body, where a banner would sit on the message's own ground and stop this being what renders.
  return `<!--\n${forComment(header.join("\n"))}\n-->\n${html}`;
}

/**
 * Files the message where a developer reads it. **Never throws**: the send is refused either way, and a
 * sink failure taking the refusal's place would report a message as sent.
 */
async function writeToSink(message: OutboundMail, traceId: string): Promise<void> {
  const directory = path.join(process.cwd(), MAIL_SINK_DIR);
  const stem = sinkFileStem(message.tags[OUTBOX_TAG], now());

  try {
    await mkdir(directory, { recursive: true });

    // `wx`, so a message never overwrites another's file: a name holds its row and its millisecond, so a clash is a
    // fault to see rather than a message to lose.
    await writeFile(path.join(directory, `${stem}.html`), sinkDocument(message, traceId), { encoding: "utf8", flag: "wx" });
  } catch (error) {
    // The errno token, never the thrown message, which carries the path: the line says which failure
    // to fix without naming a directory the developer is about to be told to open anyway.
    logger.error("mail.sink_failed", undefined, {
      error_name: errnoCode(error) ?? (error instanceof Error ? error.name : "unknown"),
      trace_id: traceId,
    });
  }
}

/** What drains settled: how many of their reports the backend answered with each outcome. */
type DrainCount = Record<FLOutboxResultOutcome, number>;

const no = (): DrainCount => ({ sent: 0, repeated: 0, abandoned: 0, held: 0, ignored: 0 });

interface DrainState {
  /** Every drain's counts since the hourly pass last took them, whichever started the drain: a write's or the pass. */
  sinceLastPass: DrainCount;
  /** The one drain this process runs, and the one every call made while it runs waits on. */
  running: Promise<void> | undefined;
  after: Promise<void> | undefined;
}

const DRAIN_STATE = Symbol.for("fl.mailDrain");

/** Registered globally, since the bundler may evaluate this module more than once. */
const state: DrainState = ((globalThis as { [DRAIN_STATE]?: DrainState })[DRAIN_STATE] ??= {
  sinceLastPass: no(),
  running: undefined,
  after: undefined,
});

/**
 * What every drain in this process settled since the last call, `abandoned` the mails the heartbeat reports: a mail is
 * given up by whichever drain meets it, and most drains are a write's.
 */
export function takeDrainCounts(): DrainCount {
  const taken = state.sinceLastPass;
  state.sinceLastPass = no();

  return taken;
}

/**
 * Every mail owed now, each outcome reported as its send returns, so a drain cut short leaves only the one in flight
 * unreported; one drain runs at a time, and a failed hand-out or report rejects, its rows returning once their lease lapses.
 */
export function drainOutbox(): Promise<void> {
  if (state.running !== undefined) {
    // One drain for every call made while one runs, started from the first such call's context, so its lines carry that
    // caller's trace rather than the running drain's.
    const after = () => {
      state.after = undefined;
      return drainOutbox();
    };
    state.after ??= state.running.then(after, after);
    return state.after;
  }

  const run = drain().finally(() => {
    state.running = undefined;
  });
  state.running = run;

  return run;
}

/**
 * Claims until a claim holds nothing, or the provider refuses the whole account: a mail handed back since the drain began waits
 * for the next drain, so a provider refusing every mail ends this one rather than keeping it going.
 */
async function drain(): Promise<void> {
  const began_at = now().toISOString();
  let isRefused = false;

  while (!isRefused) {
    const { lease, mails, abandoned } = await outboxPostHandout({ began_at });
    state.sinceLastPass.abandoned += abandoned;
    if (lease === null) return;

    for (const mail of mails) {
      // The rest of a page claimed before the account was refused goes back unsent, as every send would be refused.
      const settled: SendOutcome = isRefused ? { id: mail.id, result: "retry", delivery_reason: null } : await sendHandedOut(mail);
      const { status, endsDrain = false, ...attempt } = settled;
      isRefused ||= endsDrain;
      const report = { lease, ...attempt };
      // The provider's name for a refusal is its own token, kept only where the endpoint takes it: the outcome stands
      // without one.
      const body = OutboxPostResultBody.safeParse(report).data ?? { ...report, delivery_reason: null };
      const { outcome } = await outboxPostResult(body);
      state.sinceLastPass[outcome] += 1;
      // The one record of a send given up that outlives its row, which a sign-in code's lapse deletes: never the address.
      if (outcome === "abandoned") logger.warn("outbox.given_up", { kind: mail.data.kind, status, delivery_reason: body.delivery_reason });
    }
  }
}

/** One send's report, its claim aside, with what the drain alone reads: the refusal's status, and whether it ends the drain. */
type SendOutcome = Omit<FLOutboxResultPayload, "lease"> & { status?: number; endsDrain?: boolean };

/**
 * Sent under the hand-out's own idempotency key: the provider collapses a repeat of this send, and a later hand-out mints
 * a fresh link under a key of its own (https://resend.com/docs/dashboard/emails/idempotency-keys).
 */
async function sendHandedOut(mail: FLOutboxHandout): Promise<SendOutcome> {
  // The ban was judged at the hand-out on this exact spelling, so a name or other wrapping the provider would still
  // reach the mailbox inside is given up rather than sent.
  if (!isOneBareMailbox(mail.to)) return { id: mail.id, result: "abandon", delivery_reason: null };

  // Opened here alone, sealed under the same key where the mail was owed, and held by this scope alone: never on a
  // line, never in an error.
  let secret: string | null = null;
  try {
    if (mail.secret !== null) secret = await symmetricDecrypt({ key: authSecret(), data: mail.secret });
  } catch (error) {
    // Given up rather than thrown: sealed under a key since replaced, the row would stop every drain until it lapses,
    // each claiming it first. The error's name alone, which quotes no value.
    logger.error("outbox.secret_unreadable", undefined, { kind: mail.data.kind, name: error instanceof Error ? error.name : undefined });
    return { id: mail.id, result: "abandon", delivery_reason: null };
  }
  const message = mailFor(mail.data.kind, mail.data, { token: mail.token, secret, origin: frontend_config.AUTH_URL });

  const outbound: OutboundMail = {
    to: mail.to,
    ...renderMail(message),
    tags: { [OUTBOX_TAG]: mail.id },
    idempotencyKey: `outbox/${mail.id}/${String(mail.attempt)}`,
  };
  const traceId = getRequestTraceId() ?? mintTraceId();

  // Both halves fail closed, since a local stack's database is a production dump of real people's addresses: a
  // deployment other than `production`, or one holding no key, mails nobody.
  const apiKey = authResendKey();
  if (frontend_config.APP_ENV !== "production" || apiKey === undefined) {
    // Never on production, which reaches this arm only where `SKIP_ENV_VALIDATION` stood the key's
    // requirement down: a file there would leave a live sign-in code on the host's disk.
    if (frontend_config.APP_ENV !== "production") await writeToSink(outbound, traceId);

    // No line of its own: the row's `held` state is the record, and the filed copy carries the row's id among its tags.
    return { id: mail.id, result: "held", delivery_reason: null };
  }

  try {
    await deliver(outbound, apiKey, traceId);
    return { id: mail.id, result: "sent", delivery_reason: null };
  } catch (error) {
    // The provider's own name for a refusal goes onto the row, and its status beside it onto a give-up's line.
    return {
      id: mail.id,
      result: resultOf(error),
      delivery_reason: error instanceof MailSendError ? (error.providerErrorName ?? null) : null,
      ...(error instanceof MailSendError ? { status: error.statusCode, endsDrain: error.refusesEverySend } : {}),
    };
  }
}

/**
 * A failed send's outcome. A refusal the provider names temporary, one of the whole account, and a send that broke off are
 * tried again and never count toward giving up; any other refusal is one this mail would meet each time.
 */
function resultOf(error: unknown): Exclude<FLOutboxResultKind, "sent" | "held"> {
  if (error instanceof MailSendError) return error.isTransient ? "retry" : "abandon";
  if (error instanceof APINetworkError) return "retry";

  // A fault of this code rather than of the send: the drain stops, and the row returns once its lease lapses.
  throw error;
}

/**
 * A refusal never carries the provider's message, which names the recipient: `MailSendError` takes the stable `name`
 * field instead.
 */
async function deliver(
  { to, subject, html, text, sender, tags, idempotencyKey }: OutboundMail,
  apiKey: string,
  traceId: string,
): Promise<void> {
  const signal = boundCall(MAIL_TIMEOUT_MS);

  const failNetwork = (error: unknown) =>
    new APINetworkError({
      message: "Mail request failed.",
      traceId,
      originalError: error,
    });

  const headers: Record<string, string> = {
    // The narrowed local, never the config read again: a template literal renders an absent key as
    // `Bearer undefined` and the type checker says nothing.
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
    "Idempotency-Key": idempotencyKey,
  };

  const body = JSON.stringify({
    from: senderRow(sender),
    reply_to: REPLY_TO,
    to,
    subject,
    html,
    text,
    tags: Object.entries(tags).map(([name, value]) => ({ name, value })),
  });

  const attempt = async (): Promise<void> => {
    let res: Response;
    try {
      res = await fetch(MAIL_ENDPOINT, { method: "POST", headers, body, signal });
    } catch (error) {
      throw failNetwork(error);
    }

    if (res.ok) {
      // Nothing of an acceptance is read. Its body is released rather than left to the garbage collector, as undici's
      // README asks of a body never consumed, and a release that fails still leaves a message that went.
      await res.body?.cancel().catch(() => undefined);
      return;
    }

    let providerErrorName: string | undefined;
    try {
      const refused: unknown = await res.json();
      providerErrorName = refused && typeof refused === "object" && "name" in refused ? String(refused.name) : undefined;
    } catch (error) {
      // A stalled body aborts here rather than inside `fetch`. An unparseable one is left to the status alone.
      if (error instanceof Error && error.name === "TimeoutError") throw failNetwork(error);
    }

    throw new MailSendError({
      message: "The mail provider refused the message.",
      statusCode: res.status,
      providerErrorName,
      traceId,
    });
  };

  // The first attempt that broke off, which the provider may have accepted: a refusal answering a
  // later attempt says nothing about it, so the send ends as that network failure, of unknown outcome.
  let brokeOff: APINetworkError | undefined;
  const giveUp = (error: unknown): never => {
    throw brokeOff === undefined || error instanceof APINetworkError ? error : brokeOff;
  };

  for (let attemptNumber = 1; ; attemptNumber++) {
    try {
      return await attempt();
    } catch (error) {
      if (error instanceof APINetworkError) brokeOff ??= error;

      // A network failure is tried again under the send's idempotency key, which the provider documents as
      // collapsing the repeat of a message it accepted before the connection broke.
      const repeatable = error instanceof MailSendError ? error.isTransient && !error.refusesEverySend : error instanceof APINetworkError;

      // An aborted budget ends it too: the timeout that cut the attempt leaves nothing to retry in.
      if (!repeatable || attemptNumber >= MAIL_ATTEMPTS || signal.aborted) giveUp(error);

      try {
        await pause(MAIL_RETRY_DELAY_MS, undefined, { signal });
      } catch {
        // The budget ending cuts the wait short, which Node's timer answers with an `AbortError`, its one rejection
        // here: the check below ends the send.
      }

      // The budget ran out mid-wait. Attempting anyway would draw a request the aborted signal
      // kills, reporting the provider's own refusal as this application's timeout.
      if (signal.aborted) giveUp(error);
    }
  }
}
