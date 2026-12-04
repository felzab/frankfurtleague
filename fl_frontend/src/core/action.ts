import "server-only";

import { revalidateTag, updateTag } from "next/cache";
import { unstable_rethrow } from "next/navigation";

import { z } from "zod";

import { getAccountSession, judgeAdminRequest, passesPasskeyTouch } from "./auth/guards";
import { boxesOf, EVERY_ROW, rulesOf } from "./boxRules";
import { COPY } from "./copy/shared";
import { asSignInIdentifier, KONTAKT_EMAIL_MAX_LENGTH } from "./emailAddress";
import { APIBadStatusError, loggedByBackend, requestOf } from "./errors";
import { logger } from "./logging";
import { logRefused } from "./refused";
import { getRequestActor, markDryRun, requestWriteMayStand } from "./requestScope";
import { phraseOf, sentenceOf } from "./ruleMessage";
import { SITE_CACHE_TAG } from "./siteCache";
import { getSubjectSession } from "./subject";
import { runWithIncomingTrace } from "./traceScope";
import { turnstileRefusal } from "./turnstile";
import { TURNSTILE_FIELD } from "./turnstileToken";
import { fieldMessage } from "./zodGerman";

import type { AdminRefusal, JudgedSession } from "./auth/guards";
import type { Boxes, BoxRules } from "./boxRules";
import type { Words as CatalogueWords, Copy } from "./copy";
import type { Code, FieldCode, FLRefusedField } from "./generated/client/types";
import type { SubjectSession } from "./subject";

/** What a server action answers its form: done with its value, or refused with each box's message and the status line's. */
export type ActionAnswer<Value = undefined> =
  | Done<Value>
  | ({
      ok: false;
      fieldErrors?: Readonly<Record<string, Copy>>;
      /** The kind of the fault each box's message words, by the box: a backend code or rule, or `required`. */
      kinds?: Readonly<Record<string, FLRefusedField["kind"]>>;
    } & Said);

type Done<Value> = {
  ok: true;
  value: Value;
  note?: Copy;
  /** The done word of the act that ran where its press names another, such as a decline from an admission's dialog. */
  done?: Copy;
  /** An act that partly happened, neither a clean save nor a refusal that left everything as it stood. */
  warn?: true;
};

/** What a refusal says beside its boxes, a lane's own included. */
type Said = {
  reason?: Copy;
  errorCode?: Code;
  ask?: SaveQuestion;
  /** A refusal of an act that partly happened, its reason read in the warn tone. */
  warn?: true;
  /** The person, or the browser on their behalf, closed the passkey sheet: the act never ran, and nothing is said. */
  closed?: true;
};

/** A save the server holds back until the person confirms what it would set off beyond the record, such as later results. */
export type SaveQuestion = {
  subject: Copy;
  /** None where the question, its verb and its subject, already says what the save sets off. */
  consequence?: Copy;
  facts?: ReadonlyArray<{ readonly label: Copy; readonly value: CatalogueWords }>;
  /** Names what was confirmed, so a save that would now set off something else is asked about again. */
  confirm: string;
};

/** The fields of a list's record, each under its list's every row; a list of single values holds none. */
type RowField<Item, List extends string> = Item extends readonly unknown[]
  ? never
  : Item extends object
    ? `${List}.${typeof EVERY_ROW}.${keyof Item & string}`
    : never;

/**
 * The dotted path of every leaf of an input, its box's key: a list is one leaf holding every item, and a list of records
 * adds each record's fields, declared for every row at once.
 */
type Field<T, Above extends string = ""> = T extends readonly unknown[]
  ? never
  : T extends object
    ? {
        [K in keyof T & string]-?: NonNullable<T[K]> extends readonly (infer Item)[]
          ? `${Above}${K}` | RowField<Item, `${Above}${K}`>
          : NonNullable<T[K]> extends object
            ? Field<NonNullable<T[K]>, `${Above}${K}.`>
            : `${Above}${K}`;
      }[keyof T & string]
    : never;

/** What every lane declares: its name for the failure line, its input's schema, and the boxes its refusals land on. */
type Declared<Schema extends z.ZodType> = {
  readonly name: string;
  /** The generated request schema, or a draft built from its fields, so every published bound holds the input. */
  readonly input: Schema;
  /**
   * The boxes this screen shows by their dotted input paths, `*` standing for a row's index; an editor's `changes` need no
   * entry, and a field the form carries unseen, such as a record's id or its version, is none.
   */
  readonly boxes?: readonly Field<z.output<Schema>>[];
  /**
   * Each box by the path the backend names its field by, where the two differ, `*` on both sides for a row's field, as
   * `"bericht.scorers.*.minute": "changes.scorers.*.minute"`.
   */
  readonly paths?: { readonly [path: string]: Field<z.output<Schema>> };
  /**
   * The example a box's „Format: …“ message names, by the box, where its shape names none or another (`rulesOf`); a row's
   * field names it for every row.
   */
  readonly examples?: { readonly [F in Field<z.output<Schema>>]?: Copy };
};

/** The kind of a box the lane's own judge finds empty where the save needs it, worded as the parse words an empty box. */
const REQUIRED = "required";

/**
 * A fault a lane's own judge finds on a box, keyed as the parse keys its issues, built only where the backend cannot
 * judge: against the sign-in store, over a stored record merged with an editor's changes, or on a row only the lane knows.
 */
export type Fault = { readonly box: string; readonly kind: FieldCode | typeof REQUIRED; readonly ctx: FLRefusedField["ctx"] };

/** A fault on `box`, worded by `kind`'s phrase from the bounds `ctx` holds, as the builder words the backend's. */
export const fault = (box: string, kind: FieldCode | typeof REQUIRED, ctx: FLRefusedField["ctx"] = {}): Fault => ({ box, kind, ctx });

/**
 * What a lane's body answers: done, a refusal naming no box, or its faults for the builder to word and place, since
 * `fieldErrors` and `kinds` are the builder's alone.
 */
// One refusal arm, its faults optional: a second arm for the faults would cost every body's `{ ok: true }` its literal.
export type LaneAnswer<Value = undefined> =
  Done<Value> | ({ ok: false; fieldErrors?: never; kinds?: never; faults?: readonly (Fault | FLRefusedField)[] } & Said);

/**
 * A lane's faults, each placed by the builder, beside the backend's code where a backend refusal joined them: what a
 * lane's helper answers where it finds any.
 */
export type Faulted = { ok: false; faults: readonly (Fault | FLRefusedField)[]; errorCode?: Code };

type Run<Schema extends z.ZodType, Context, Value> = (input: z.output<Schema>, context: Context) => Promise<LaneAnswer<Value>>;

/**
 * The address the page was drawn for, since a page whose session ended would act as whichever account the browser
 * holds now, a touch's own sign-in included.
 */
export const PAGE_HOLDER = { holder: z.string().min(1).max(KONTAKT_EMAIL_MAX_LENGTH) };

/**
 * A digit box's text held to its rule as a number: an empty box no value, digits alone their figure, anything else the
 * text as typed, which the rule refuses in its own words.
 */
export const numberBox = <Figure extends z.ZodType>(rule: Figure) =>
  z.preprocess((value) => (value === "" ? null : typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value), rule);

/** A text box whose emptiness is no value, held to its rule: an empty box `null`, anything else as typed. */
export const blankIsNull = <Text extends z.ZodType>(rule: Text) => z.preprocess((value) => (value === "" ? null : value), rule);

/** A checkbox read as yes or no: a ticked box posts „on“, an unticked or unoffered one nothing. */
export const ticked = z.preprocess((value) => value === "on", z.boolean());

/** Declarable only over an input carrying `PAGE_HOLDER`, so no such act is posted without it. */
type Held<Schema extends z.ZodType> = z.output<Schema> extends { readonly holder: string } ? unknown : never;

/**
 * The passkey touch, which an act on its fixed list declares, on the administration's lane or the account's claim: the
 * browser asks it on every final press, and the act runs only on a session a passkey sign-in made within
 * `PASSKEY_TOUCH_SECONDS`, for an administrator, and only for the address its page was drawn for; an address holding no
 * grant passes. On the account's claim the touch's whole strength rests on `served.isAdmin` being the grant read on
 * this request, which the account's guard throws on rather than answer unread as none.
 */
type Touched<Schema extends z.ZodType> =
  | { readonly passkey?: never; readonly dryRun?: never }
  | ({
      readonly passkey: true;
      /**
       * A touched write's dry run, which a lane over a backend `dry_run` judged by the write's own code path declares:
       * the kit sends the act once as its dry run before it asks the touch, so a refusal stands on its field with the
       * input kept, and asks the touch only once the dry run passed. The body hands its context's `dryRun` to the
       * backend call and skips every effect of its own on it, since a declared dry run passes no touch, save one that
       * takes access away from an address its refusal shows has already lost it, as the ban's ending of a listed
       * address's sessions does; the guard, the parse and the holder are judged on it as on the write. A lane declaring
       * none is told `false` on every call, its touch judged on each.
       */
      readonly dryRun?: true;
    } & Held<Schema>);

/** What the body of a lane that may declare a dry run is told beside its context: whether this call is the dry run. */
type DryRunContext = { readonly dryRun: boolean };

/** An administrator's write: the administrator's guard admits the caller before anything else runs. */
type AdminLane<Schema extends z.ZodType, Value> = Declared<Schema> &
  Touched<Schema> & {
    readonly lane: "admin";
    readonly run: Run<Schema, DryRunContext, Value>;
  };

/** What the account's guard hands an act of the account: the person, and the session it judged. */
type AccountContext = { readonly subject: SubjectSession; readonly served: JudgedSession };

/**
 * A person's write by its claim: a record of their own, which the backend authorises, or an act of Konto, which the
 * account's own guard admits too, so a session an administrator's mailbox made changes nothing of that account.
 */
type PersonLane<Schema extends z.ZodType, Value> = Declared<Schema> & { readonly lane: "person" } & (
    | {
        readonly claim: "record";
        // A record's claim judges no grant, which the touch rests on.
        readonly passkey?: never;
        readonly run: Run<Schema, { readonly subject: SubjectSession }, Value>;
      }
    | ({
        readonly claim: "account";
        readonly run: Run<Schema, AccountContext & DryRunContext, Value>;
      } & Touched<Schema> &
        Held<Schema>)
  );

/**
 * A write anybody may send: the bot check answers before anything of the input is read, or the lane names why a
 * script choosing what it sends gains nothing here, never both.
 */
type PublicLane<Schema extends z.ZodType, Value> = Declared<Schema> & {
  readonly lane: "public";
  readonly run: Run<Schema, undefined, Value>;
} & (
    | { readonly botCheck: true; readonly exempt?: never }
    // A mailed link's token is the whole credential, minted for one mailbox and spent by its answer or its stop.
    | { readonly exempt: "mailedLink"; readonly botCheck?: never }
  );

type Lane<Schema extends z.ZodType, Value> = AdminLane<Schema, Value> | PersonLane<Schema, Value> | PublicLane<Schema, Value>;

/**
 * Every code that is no refusal of what the request asked: a credential the request lacked, a route or a method the API
 * does not serve, the store failing, the server failing, and a write whose outcome is unknown. Each answers the shared
 * failure line, since reading the page again repairs none of them, and is judged by its code alone, whatever the
 * status it came with. A refused payload and an unreadable body, which mean a page older than the API, a record gone or
 * a version raised since the page was read, and every other code the catalogue does not word answer the stale-page
 * line, save `actor_not_admin`, which reads the line saying the grant is gone.
 */
const NOT_A_REFUSAL: ReadonlySet<Code> = new Set<Code>([
  "access_key_refused",
  "missing_actor",
  "session_refused",
  "no_route",
  "method_not_served",
  "database_failed",
  "unknown_outcome",
  "unhandled_crash",
  "stored_data_invalid",
]);

/**
 * The admin guard's refusals: an ended sign-in and a missing grant each in the words of what holds, and a grant the
 * backend left unread, an outage nothing the person does repairs, as every other failure.
 */
const TURNED_AWAY: Readonly<Record<AdminRefusal, Copy>> = {
  signIn: COPY.shared.failure.signInExpired,
  noGrant: COPY.shared.failure.accessGone,
  unread: COPY.shared.failure.unexpected,
};

const UNEXPECTED = { ok: false, reason: COPY.shared.failure.unexpected } as const;

// Pydantic's `str_strip_whitespace` from both ends plus U+001C to U+001F, harmless since the stripped text is what is
// sent, and never JavaScript's `trim`, whose set adds the U+FEFF the backend keeps.
const ENDS = /^[\p{White_Space}\x1c-\x1f]+|[\p{White_Space}\x1c-\x1f]+$/gu;

/** Every text in the input stripped as the backend strips it, so a bound is judged on what the backend stores. */
function stripped(value: unknown): unknown {
  if (typeof value === "string") return value.replaceAll(ENDS, "");
  if (Array.isArray(value)) return value.map(stripped);
  if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, stripped(inner)]));
  }
  return value;
}

/** A posted form as an object, each box under its name, a name posted twice keeping its last value. */
const posted = (raw: unknown): unknown => (raw instanceof FormData ? Object.fromEntries(raw) : raw);

/**
 * A refused path as the box it belongs to: `key`, the box's own, the path's names and indices joined by dots;
 * `declared`, the path a lane declares it by, `*` standing for each index; and `rows`, those indices in order.
 */
type Box = { readonly key: string; readonly declared: string; readonly rows: readonly number[] };

/**
 * The box an issue belongs to: the indices ending a path go, since a list's box holds every item (`stufen.1` is
 * `stufen`'s), and an index with a name after it stays, being a row's (`scorers.2.minute`).
 */
function fieldOf(path: readonly PropertyKey[]): Box | undefined {
  const key: string[] = [];
  const declared: string[] = [];
  const rows: number[] = [];
  // Indices wait for the name after them, which alone makes them a row's.
  let waiting: number[] = [];
  for (const segment of path) {
    if (typeof segment === "number" && key.length > 0) {
      waiting.push(segment);
      continue;
    }
    if (typeof segment !== "string") break;
    key.push(...waiting.map(String), segment);
    declared.push(...waiting.map(() => EVERY_ROW), segment);
    rows.push(...waiting);
    waiting = [];
  }
  return key.length === 0 ? undefined : { key: key.join("."), declared: declared.join("."), rows };
}

/**
 * The fields a page fills from the build that drew it, a consent press's labels: one refused means a deploy moved the
 * words since, so the press answers as a stale page, read again showing the words the labels now name.
 */
const BUILT_INTO_THE_PAGE: ReadonlySet<PropertyKey> = new Set(["text_versions"]);

/** A posted form with its page's unseen labels, `text_versions.scope` and `.media`, nested as a consent's write names them. */
export const withPostedLabels = (raw: unknown): unknown => {
  if (typeof raw !== "object" || raw === null) return raw;
  const form = raw as Readonly<Record<string, unknown>>;
  return { ...form, text_versions: { scope: form["text_versions.scope"], media: form["text_versions.media"] } };
};

/** A declared box as the one a refusal lands on: each `*` takes the row the refused path names at its place. */
function inRows(box: string, rows: readonly number[]): string | undefined {
  const left = [...rows];
  const segments = box.split(".").map((segment) => (segment === EVERY_ROW ? left.shift() : segment));
  return segments.includes(undefined) ? undefined : segments.join(".");
}

/**
 * The input parsed, or the answer placing each issue on its box: one on a field built into the page answers as a stale
 * page, and one on no box as the unexpected failure.
 */
function parsed<Schema extends z.ZodType>(
  declared: Declared<Schema>,
  raw: unknown,
): { input: z.output<Schema> } | { answer: ActionAnswer<never> } {
  const rules = rulesOfLane(declared);
  const fieldErrors: Record<string, Copy> = {};
  const result = declared.input.safeParse(stripped(posted(raw)), {
    // Asked per parse: the German map reads the raw issue's input and schema, which a finished parse's issues lack.
    error: (issue) => {
      const path = issue.path ?? [];
      const field = fieldOf(path);
      const example = field === undefined ? undefined : rules[field.declared]?.example;
      const line = fieldMessage(issue, example === undefined ? {} : { [path.map(String).join(".")]: example });
      // The first issue on a box is the one it shows.
      if (field !== undefined) fieldErrors[field.key] ??= line;
      return line;
    },
  });
  if (result.success) return { input: result.data };
  if (result.error.issues.some(({ path: [head] }) => head !== undefined && BUILT_INTO_THE_PAGE.has(head))) {
    return { answer: { ok: false, reason: COPY.shared.failure.stale } };
  }

  // A schema's own message words its issue past the map above, which leaves it on no box.
  const unplaced = result.error.issues.some((issue) => {
    const field = fieldOf(issue.path);
    return field === undefined || fieldErrors[field.key] === undefined;
  });
  return { answer: unplaced ? UNEXPECTED : { ok: false, fieldErrors } };
}

/** The object an editor's input holds its boxes in, each under its name. */
const CHANGES = "changes";

/** Each input's boxes, walked once (`boxesOf`): an action's every refusal and its page's rules read the same walk. */
const WALKED = new WeakMap<z.core.$ZodType, Boxes>();

function boxesIn(input: z.core.$ZodType): Boxes {
  const walked = WALKED.get(input);
  if (walked !== undefined) return walked;
  const boxes = boxesOf(input);
  WALKED.set(input, boxes);
  return boxes;
}

/** Each lane's box rules, read once: the browser's pass and the parse's field messages name one example per box. */
const LANE_RULES = new WeakMap<object, BoxRules>();

function rulesOfLane<Schema extends z.ZodType>(declared: Declared<Schema>): BoxRules {
  const read = LANE_RULES.get(declared);
  if (read !== undefined) return read;
  const rules = rulesOf(boxesIn(declared.input), declared.examples);
  LANE_RULES.set(declared, rules);
  return rules;
}

/**
 * The box a refused path stands for: the one `paths` renames it to, else its own where `boxes` declares it, else the
 * editor's box of that name under `changes`, whose name may hold dots of its own (`rules.win_points`).
 */
function boxFor<Schema extends z.ZodType>(declared: Declared<Schema>, path: string): string | undefined {
  const renamed: string | undefined = declared.paths?.[path];
  if (renamed !== undefined) return renamed;
  if (declared.boxes?.some((box) => box === path) ?? false) return path;
  const change = `${CHANGES}.${path}`;
  return boxesIn(declared.input).has(change) ? change : undefined;
}

/** A fault's box on this screen: a lane's own by its key, a backend fault's where `boxFor` finds its path, else none. */
function boxOf<Schema extends z.ZodType>(declared: Declared<Schema>, refused: Fault | FLRefusedField): string | undefined {
  if ("box" in refused) return refused.box;
  const field = fieldOf(refused.path);
  const shown = field === undefined ? undefined : boxFor(declared, field.declared);
  return field === undefined || shown === undefined ? undefined : inRows(shown, field.rows);
}

/** A fault as the catalogue words it, by its own kind, a lane's naming its field by the path its box's key spells. */
const asWorded = (refused: Fault | FLRefusedField) =>
  "box" in refused ? { kind: refused.kind, ctx: refused.ctx, path: refused.box.split(".") } : refused;

/**
 * Every fault of one refusal, each by its own kind: its phrase on its box, else its sentence on the status line, else the
 * stale-page line; `undefined` where the catalogue words none of them here.
 */
function placed<Schema extends z.ZodType>(
  declared: Declared<Schema>,
  code: Code | undefined,
  refusals: readonly (Fault | FLRefusedField)[],
): ActionAnswer<never> | undefined {
  const fieldErrors: Record<string, Copy> = {};
  const kinds: Record<string, FLRefusedField["kind"]> = {};
  let reason: Copy | undefined;
  let unworded = false;
  for (const refused of refusals) {
    const box = boxOf(declared, refused);
    const worded = asWorded(refused);
    const phrase = refused.kind === REQUIRED ? COPY.shared.field.required : phraseOf(worded);
    if (box !== undefined && phrase !== undefined) {
      if (fieldErrors[box] === undefined) {
        fieldErrors[box] = phrase;
        kinds[box] = refused.kind;
      }
      continue;
    }
    const sentence = sentenceOf(worded);
    if (sentence === undefined) unworded = true;
    reason ??= sentence;
  }
  if (Object.keys(fieldErrors).length === 0 && reason === undefined) return undefined;
  const line = reason ?? (unworded ? COPY.shared.failure.stale : undefined);
  return {
    ok: false,
    ...(code === undefined ? {} : { errorCode: code }),
    ...(Object.keys(fieldErrors).length > 0 ? { fieldErrors, kinds } : {}),
    ...(line === undefined ? {} : { reason: line }),
  };
}

/**
 * A refusal in the catalogue's words where this screen can place them, each fault on its box or a gate's sentence on the
 * status line; `undefined` where it cannot.
 */
function worded<Schema extends z.ZodType>(
  declared: Declared<Schema>,
  code: Code,
  fields: readonly FLRefusedField[],
): ActionAnswer<never> | undefined {
  if (fields.length > 0) return placed(declared, code, fields);
  const reason = sentenceOf({ kind: code, ctx: {}, path: [] });
  return reason === undefined ? undefined : { ok: false, errorCode: code, reason };
}

/**
 * A lane's answer as the form reads it: its faults placed as the backend's are under their first code, the stale-page
 * line where none is worded here, and any other answer as it came.
 */
function settled<Schema extends z.ZodType, Value>(declared: Declared<Schema>, answer: LaneAnswer<Value>): ActionAnswer<Value> {
  if (answer.ok || answer.faults === undefined) return answer;
  const code = answer.errorCode ?? answer.faults.map(({ kind }) => kind).find((kind): kind is FieldCode => kind !== REQUIRED);
  return (
    placed(declared, code, answer.faults) ?? {
      ok: false,
      ...(code === undefined ? {} : { errorCode: code }),
      reason: COPY.shared.failure.stale,
    }
  );
}

/**
 * The backend's refusal in the catalogue's words wherever this screen places them; else the shared failure line for a
 * code that refuses nothing the request asked (`NOT_A_REFUSAL`), and the stale-page line for every other: the screen
 * offered what the API now refuses, so the page read again shows the record as it stands. Of the codes the catalogue
 * leaves unworded, `actor_not_admin` alone reads the line saying the grant is gone, lost between the guard's read and
 * the backend's.
 */
function refused<Schema extends z.ZodType>(declared: Declared<Schema>, code: Code, fields: readonly FLRefusedField[]): ActionAnswer<never> {
  const answer = worded(declared, code, fields);
  if (answer !== undefined) return answer;
  if (code === "actor_not_admin") return { ok: false, errorCode: code, reason: COPY.shared.failure.accessGone };
  return { ok: false, errorCode: code, reason: NOT_A_REFUSAL.has(code) ? COPY.shared.failure.unexpected : COPY.shared.failure.stale };
}

/**
 * Logged by name alone, an action's callee may throw with a submitted value in its message; a failure the backend
 * answered is its own line's, so it is written once.
 */
function logFailure(name: string, error: unknown): void {
  if (loggedByBackend(error)) return;
  logger.error("action.failed", undefined, { action: name, name: error instanceof Error ? error.name : "unknown", ...requestOf(error) });
}

/** A person with no session turned away, logged as a page's turn-away is. */
function turnedAwayPerson(operation: string): ActionAnswer<never> {
  logRefused(operation, "no_session");
  return { ok: false, reason: COPY.shared.failure.signInExpired };
}

/**
 * An act whose recorded actor is not the address its page was drawn for, answered as that page's sign-in ended, which is
 * what happened to it; `undefined` where the two are one address.
 */
function anotherHolder(input: unknown): ActionAnswer<never> | undefined {
  // `Held` declares the touch and the account's claim only over an input carrying the holder.
  const { holder } = input as { readonly holder: string };
  return asSignInIdentifier(holder) === getRequestActor()?.email ? undefined : { ok: false, reason: COPY.shared.failure.signInExpired };
}

/**
 * Past a lane's guard, in this order: its touch on the guard's actor and grant, skipped on the dry run, which writes
 * nothing; the parse; the holder a touched or account act names; and `run`.
 */
async function admitted<Schema extends z.ZodType, Value>(
  lane: Lane<Schema, Value>,
  raw: unknown,
  granted: boolean,
  dryRun: boolean,
  run: (input: z.output<Schema>) => Promise<LaneAnswer<Value>>,
): Promise<ActionAnswer<Value>> {
  const touched = "passkey" in lane && lane.passkey === true;
  if (touched && !dryRun && !passesPasskeyTouch(getRequestActor(), granted)) return { ok: false, reason: COPY.shared.failure.unexpected };
  const read = parsed(lane, raw);
  if ("answer" in read) return read.answer;
  const held = touched || (lane.lane === "person" && lane.claim === "account");
  return (held ? anotherHolder(read.input) : undefined) ?? settled(lane, await run(read.input));
}

/** The lane's guard, its touch, the parse and the body, in that order, so no part of the input is read before the guard admits. */
async function guarded<Schema extends z.ZodType, Value>(lane: Lane<Schema, Value>, raw: unknown, asked: unknown): Promise<ActionAnswer<Value>> {
  // `asked` crosses from the browser, a dry run only as `true` on a lane declaring one, so no other call skips a touch;
  // `in` first, since a public lane declares no touch and its type names no `dryRun`.
  const dryRun = asked === true && "dryRun" in lane && lane.dryRun === true;
  if (dryRun) markDryRun();
  switch (lane.lane) {
    case "admin": {
      const judged = await judgeAdminRequest();
      if ("refused" in judged) return { ok: false, reason: TURNED_AWAY[judged.refused] };
      return admitted(lane, raw, true, dryRun, (input) => lane.run(input, { dryRun }));
    }
    case "person": {
      const subject = await getSubjectSession();
      if (subject === null) return turnedAwayPerson(lane.name);
      switch (lane.claim) {
        case "record":
          // No touch to judge: a record's claim declares none.
          return admitted(lane, raw, false, false, (input) => lane.run(input, { subject }));
        case "account": {
          const served = await getAccountSession();
          if (served === null) return turnedAwayPerson(lane.name);
          return admitted(lane, raw, served.isAdmin, dryRun, (input) => lane.run(input, { subject, served, dryRun }));
        }
      }
    }
    case "public": {
      if ("botCheck" in lane) {
        // First, before the input is read at all: nothing an unverified sender posted is parsed.
        const token = raw instanceof FormData ? raw.get(TURNSTILE_FIELD) : (raw as Partial<Record<string, unknown>> | null)?.[TURNSTILE_FIELD];
        const refusal = await turnstileRefusal(typeof token === "string" ? token : null);
        if (refusal !== null) return { ok: false, reason: refusal };
      }
      const read = parsed(lane, raw);
      return "answer" in read ? read.answer : settled(lane, await lane.run(read.input, undefined));
    }
  }
}

declare const DRY_RUN_FIRST: unique symbol;

/**
 * An action whose lane declares `dryRun: true`, which the kit's touch sends first as its dry run, marked in its type
 * alone so a touched dialog's slot can demand it.
 */
export type DryRunAction<Raw, Value = undefined> = ((raw: Raw, dryRun?: boolean) => Promise<ActionAnswer<Value>>) & {
  readonly [DRY_RUN_FIRST]: true;
};

/**
 * The one way to build a server action, as every export of a `"use server"` module is: it runs under the edge's trace,
 * behind its lane's guard, on its input stripped and parsed.
 */
export function action<Schema extends z.ZodType, Value = undefined>(
  lane: Lane<Schema, Value> & { readonly dryRun: true },
): DryRunAction<z.input<Schema> | FormData, Value>;
export function action<Schema extends z.ZodType, Value = undefined>(
  lane: Lane<Schema, Value>,
): (raw: z.input<Schema> | FormData) => Promise<ActionAnswer<Value>>;
export function action<Schema extends z.ZodType, Value>(
  lane: Lane<Schema, Value>,
): (raw: never, dryRun?: boolean) => Promise<ActionAnswer<Value>> {
  // An async function, as Next defines a server action, though its check at runtime sees only a function.
  const act = async (raw: unknown, dryRun?: unknown) => runWithIncomingTrace(() => answered(lane, raw, dryRun));
  RULES.set(act, () => rulesOfLane(lane));
  return act;
}

/**
 * Each action's box rules, read once on first asking, by the action: Next registers a server action on the function
 * itself (`registerServerReference`), so the page importing one holds the function `action` built.
 */
const RULES = new WeakMap<object, () => BoxRules>();

/**
 * The rules of every box an action's form shows, which the browser judges on the press, read on a server page and
 * handed to the form as data, since the schema stays on the server.
 */
export function boxRulesOf(act: (raw: never, dryRun?: boolean) => Promise<unknown>): BoxRules {
  const rules = RULES.get(act);
  // Every action is built by `action`, which the lint holds, so an unknown one is a function of another kind.
  if (rules === undefined) throw new TypeError(`${act.name} is no action built by \`action\`.`);
  return rules();
}

/**
 * How long a public form's failed press lets a cached read stand stale, in seconds, above 0 since `{ expire: 0 }` renders
 * the page again in the same response, as `updateTag` does.
 */
const STALE_AFTER_FAILED_PRESS = 5;

/**
 * The lane and its body, any throw but a backend refusal answered as the unexpected failure, since a throw carrying
 * Next's `digest` reads the page again in the browser as though the press may have landed.
 */
async function answered<Schema extends z.ZodType, Value>(
  lane: Lane<Schema, Value>,
  raw: unknown,
  dryRun: unknown,
): Promise<ActionAnswer<Value>> {
  // Set once the answer is a failure; a redirect or a not-found leaves it unset, being how a body leads on.
  let failed = false;
  try {
    const answer = await guarded(lane, raw, dryRun);
    failed = !answer.ok;
    return answer;
  } catch (error) {
    // Next's redirect and not-found pass through.
    unstable_rethrow(error);
    failed = true;
    if (error instanceof APIBadStatusError && error.serverErrorCode !== undefined) {
      return refused(lane, error.serverErrorCode, error.refusedFields);
    }
    logFailure(lane.name, error);
    return UNEXPECTED;
  } finally {
    // Cleared whatever the answer, since a write may stand behind a throw, and never for a write refused or unsent, so a
    // refused editor keeps what was typed.
    if (requestWriteMayStand()) {
      // Without a render, so the failed form keeps its typed values and replay key and a second press repeats the first.
      if (lane.lane === "public" && failed) revalidateTag(SITE_CACHE_TAG, { expire: STALE_AFTER_FAILED_PRESS });
      // Rendered again in this response, so a failed save shows whether it landed.
      else updateTag(SITE_CACHE_TAG);
    }
  }
}
