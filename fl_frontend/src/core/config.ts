import "server-only";

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { z } from "zod";

import { BootRefusal } from "./bootRefusal";
import { logger } from "./logging";
import { ownKeyOf } from "./ownKeyOf";

// The class the backend's `INTERNAL_API_KEY_CHARACTERS` pins: printable ASCII without the space, which
// `secrets.compare_digest` there reads.
const INTERNAL_API_KEY = z
  .string()
  .length(64)
  .regex(/^[\x21-\x7e]+$/, "printable ASCII only, with no space");

const DEFAULT_SECRETS_DIR = "/run/secrets";

/** One file name serves the host and the container, so the database login carries this service's prefix, the backend's another. */
const SECRET_FILES = {
  MONGODB_URI: "frontend_mongodb_uri",
  AUTH_SECRET: "auth_secret",
  AUTH_RESEND_KEY: "auth_resend_key",
  RESEND_WEBHOOK_SECRET: "resend_webhook_secret",
  INTERNAL_API_KEY_BASE: "internal_api_key_base",
  INTERNAL_API_KEY_SYSTEM: "internal_api_key_system",
  INTERNAL_API_KEY_ADMIN: "internal_api_key_admin",
  TURNSTILE_SECRET_KEY: "turnstile_secret_key",
  BETTERSTACK_HEARTBEAT_URL: "betterstack_heartbeat_url",
  STUBPUNCH_KEY: "stubpunch_key",
} as const;

type SecretKey = keyof typeof SECRET_FILES;

const isSecretKey = (name: string) => ownKeyOf(SECRET_FILES, name);

// Fatal, as the backend's read is: a lenient decode turns a byte that is not UTF-8 into U+FFFD and
// hands the schema a value nobody wrote.
const UTF8 = new TextDecoder("utf-8", { fatal: true });

/** An error's errno name where it has one, its class otherwise: the one part of a read's failure that quotes nothing. */
function failureName(error: unknown): string {
  if (error instanceof Error && "code" in error && typeof error.code === "string") return error.code;

  return error instanceof Error ? error.constructor.name : "unknown failure";
}

// Never exported: it hands back every secret's value, so a suite drives it through the boot alone.
/** A file that does not exist is left out rather than failed, so the schema decides whether it was required. */
function readSecretFiles(directory: string): { values: Partial<Record<SecretKey, string>>; unreadable: string[] } {
  const values: Partial<Record<SecretKey, string>> = {};

  // The directory's own shape first, as the backend names it: missing, it would otherwise read as
  // every file missing, naming each of them where one directory is at fault.
  try {
    if (!statSync(directory).isDirectory()) return { values, unreadable: [`${directory} (ENOTDIR)`] };
  } catch (error) {
    return { values, unreadable: [`${directory} (${failureName(error)})`] };
  }

  const unreadable: string[] = [];
  for (const [key, file] of Object.entries(SECRET_FILES) as [SecretKey, string][]) {
    const path = join(directory, file);
    try {
      // `trim()` and the backend's `strip()` part at U+FEFF, U+001C-U+001F and U+0085, and a shared key's alphabet refuses
      // each on the side keeping it, so the services never hold two keys in silence.
      values[key] = UTF8.decode(readFileSync(path)).trim();
    } catch (error) {
      if (failureName(error) !== "ENOENT") unreadable.push(`${path} (${failureName(error)})`);
    }
  }

  return { values, unreadable };
}

/** `sentence` is the one the backend prints for the same boot refusal. */
interface Refusal {
  event: string;
  sentence: string;
  field: "variables" | "files";
  names: readonly string[];
}

function refuse(refusals: readonly Refusal[]): never {
  for (const { event, field, names } of refusals) logger.critical(event, { [field]: names.join(", ") });

  throw new BootRefusal(refusals.map(({ sentence, names }) => `${sentence}: ${names.join(", ")}`).join("; "));
}

function refuseInvalidEnvironment(names: readonly string[]): never {
  const variables = names.filter((name) => !isSecretKey(name));
  // By the file's name, the one an operator goes and fixes.
  const files = names.filter(isSecretKey).map((name) => SECRET_FILES[name]);

  refuse([
    ...(variables.length > 0
      ? [{ event: "system.variables_refused", sentence: "Invalid environment variables", field: "variables", names: variables } as const]
      : []),
    ...(files.length > 0
      ? [{ event: "system.files_refused", sentence: "Invalid secret files", field: "files", names: files.sort() } as const]
      : []),
  ]);
}

function refuseUnreadableSecretFiles(unreadable: readonly string[]): never {
  refuse([{ event: "system.files_unreadable", sentence: "Unreadable secret files", field: "files", names: unreadable }]);
}

// Names only, since an issue's message or its `input` can quote a rejected value a container log must never hold, and
// an empty path refuses the whole object.
function failingVariableNames(issues: readonly z.core.$ZodIssueBase[]): string[] {
  return [...new Set(issues.map(({ path }) => (path.length > 0 ? String(path[0]) : "<unknown>")))].sort();
}

// A third member would name a stack nothing here deploys.
const APP_ENVIRONMENTS = ["production", "local"] as const;

// Files only: the production stack hands each as a file secret, never a variable.
const PRODUCTION_ONLY_REQUIRED = [
  "AUTH_RESEND_KEY",
  "RESEND_WEBHOOK_SECRET",
  "TURNSTILE_SECRET_KEY",
  "BETTERSTACK_HEARTBEAT_URL",
] as const satisfies readonly SecretKey[];

// Mirrored from https://developers.cloudflare.com/turnstile/troubleshooting/testing/, which moves
// without us: every published test key, site and secret alike, takes this shape.
const TURNSTILE_TEST_KEY = /^\dx0+[A-Z]{2}$/;

/**
 * The published secret that passes its paired site key's token and refuses every real one, read wherever no secret file
 * was handed over, which production refuses, so no other deployment needs one.
 */
const TURNSTILE_TEST_SECRET_KEY = "1x0000000000000000000000000000000AA";

// A name without a default refuses a boot where it is misspelled or missing, so no shipped value serves in its place,
// and the object stands apart from the call, since the validation reads each variable off its keys.
const environment = {
  // Declared, never inferred, since the local stack sets a production host too and an origin test would call a staging
  // box production; the mailer sends on this value alone.
  APP_ENV: z.enum(APP_ENVIRONMENTS),

  API_URL: z.url(),

  // The library sets the session cookie's `secure` flag and `__Host-` prefix by this scheme, so a stray http:// ships
  // the cookie in plaintext.
  AUTH_URL: z.url().refine((raw) => {
    const { protocol, hostname } = new URL(raw);
    // The host exempts the local stack, never NODE_ENV, which that stack sets to production too.
    return protocol === "https:" || hostname === "localhost" || hostname === "127.0.0.1";
  }, "AUTH_URL must use https:// unless it points at localhost"),

  // Empty, so read as unset, in a build handed no version.
  APP_VERSION: z.string().min(1).optional(),

  // On while the stored data is changed by hand, in a restore or a migration, so no pass or drain acts on that data
  // before the steps judging it have run.
  RESTORE_HOLD: z
    .string()
    .transform((value) => value.toLowerCase())
    .pipe(z.enum(["on", "off"]))
    .default("off"),

  // Public: the bot check's widget prints it into the page.
  TURNSTILE_SITE_KEY: z.string().min(1),

  // The league's account the request and Kostenanteil mails name, set on the host and kept out of the public
  // repository; unset, the mails leave the transfer out.
  KOSTENBEITRAG_IBAN: z.string().min(1).optional(),

  // The address of the league's StubPunch, set on the host; unset, as without its key, nothing of tickets shows or runs.
  STUBPUNCH_URL: z.url({ protocol: /^https?$/ }).optional(),
};

const fromFiles = {
  MONGODB_URI: z.string().regex(/^(mongodb(?:\+srv)?):\/\/.+/, "MongoDB URI must start with 'mongodb://' or 'mongodb+srv://'"),

  // The library's own floor, which it only warns below, so a short value signs every admin session
  // behind a deploy nothing turned red.
  AUTH_SECRET: z.string().min(32),
  // Demanded below of production alone, since `APP_ENV` keeps a send off another deployment, never this being absent,
  // and by the provider's prefix, since a mangled key is answered 400 as one bad mail is, which would give up every
  // waiting mail in turn.
  AUTH_RESEND_KEY: z.string().startsWith("re_", "a key Resend issues starts with re_").optional(),

  // Stricter than `standardwebhooks`, which takes the secret with or without its prefix, since a boot refusal beats a 400
  // the provider retries for more than a day; demanded of production alone, the one deployment it sends events to.
  RESEND_WEBHOOK_SECRET: z
    .string()
    .startsWith("whsec_", "the signing secret Resend shows on the webhook's detail page starts with whsec_")
    .optional(),

  INTERNAL_API_KEY_BASE: INTERNAL_API_KEY,
  INTERNAL_API_KEY_SYSTEM: INTERNAL_API_KEY,
  INTERNAL_API_KEY_ADMIN: INTERNAL_API_KEY,

  TURNSTILE_SECRET_KEY: z.string().min(1).optional(),

  // The monitor's own address, whose token lets anyone holding it report the passes, demanded of production alone, the
  // one stack the monitor watches.
  BETTERSTACK_HEARTBEAT_URL: z.url({ protocol: /^https$/ }).optional(),

  // Empty until the league sells through StubPunch, since Compose starts no service whose secret file is missing.
  STUBPUNCH_KEY: z.string().optional(),
} satisfies Record<SecretKey, z.ZodType>;

/**
 * Handed the AUTH_URL the environment holds as it was set, each issue added here carrying a `path`, so the refusal names
 * the file to go and write rather than `<unknown>`.
 */
const schemaBeside = (authUrl: string | undefined) =>
  z
    .object({
      ...environment,
      ...fromFiles,
      // The public origin reaches FastAPI on the readiness path alone, so an API_URL sharing AUTH_URL's origin
      // keeps the landing page's and the readiness probe's monitors green while Next's 404 answers every other call.
      API_URL: environment.API_URL.refine(
        (raw) => !authUrl || new URL(raw).origin !== new URL(authUrl).origin,
        "API_URL must reach the backend directly, not through the public origin AUTH_URL names",
      ),
    })
    .superRefine((values, ctx) => {
      if (values.APP_ENV !== "production") return;

      for (const name of PRODUCTION_ONLY_REQUIRED) {
        if (values[name] === undefined) ctx.addIssue({ code: "custom", path: [name], message: `${name} is required under APP_ENV=production` });
      }

      // The key rides on every call.
      if (values.STUBPUNCH_URL?.startsWith("http:") === true) {
        ctx.addIssue({ code: "custom", path: ["STUBPUNCH_URL"], message: "STUBPUNCH_URL must use https:// under APP_ENV=production" });
      }

      // A test key passes every visitor, so production on one would run with no bot check at all.
      for (const name of ["TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY"] as const) {
        if (TURNSTILE_TEST_KEY.test(values[name] ?? "")) {
          ctx.addIssue({ code: "custom", path: [name], message: `${name} holds one of Cloudflare's test keys under APP_ENV=production` });
        }
      }
    });

type Validated = z.output<ReturnType<typeof schemaBeside>>;

/** The input the schema reads, an empty variable as unset, since Docker cannot leave a variable it passes on unset. */
function inputOf(variables: Readonly<Record<string, string | undefined>>, files: Readonly<Partial<Record<SecretKey, string>>>) {
  return {
    // The settings alone, so a secret set as a variable, which `docker inspect` prints, never passes a boot.
    ...Object.fromEntries(Object.keys(environment).map((name) => [name, variables[name] === "" ? undefined : variables[name]])),
    ...files,
  };
}

/**
 * The boot's judgement of its settings and its secret files together, since the production demand reads `APP_ENV`
 * beside the files and a boot refusing both kinds prints both lines before it throws.
 */
export function judgedSettings(
  variables: Readonly<Record<string, string | undefined>>,
  files: Readonly<Partial<Record<SecretKey, string>>>,
): Validated {
  const parsed = schemaBeside(variables.AUTH_URL).safeParse(inputOf(variables, files));
  if (!parsed.success) refuseInvalidEnvironment(failingVariableNames(parsed.error.issues));

  return parsed.data;
}

const skipValidation = process.env.SKIP_ENV_VALIDATION === "true";

// Read before the schema is, so a boot refusing an unreadable file names it rather than the
// values it left missing. A skipped validation refuses nothing: the builder holds none of these files.
const secrets = readSecretFiles(process.env.SECRETS_DIR ?? DEFAULT_SECRETS_DIR);
if (!skipValidation && secrets.unreadable.length > 0) refuseUnreadableSecretFiles(secrets.unreadable);

// Skipped, the input itself, unvalidated and undefaulted: the image's builder holds none of these values, and a test run
// withholds the store's address.
const validated = skipValidation ? (inputOf(process.env, secrets.values) as unknown as Validated) : judgedSettings(process.env, secrets.values);

type Settings = Readonly<Pick<typeof validated, keyof typeof environment>>;

/**
 * The settings, and no secret: any server module may import this, so each secret is handed out by its
 * own reader below, which the lint lets its owners alone import.
 */
export const frontend_config = Object.fromEntries(Object.entries(validated).filter(([name]) => !isSecretKey(name))) as Settings;

export const mongodbUri = (): string => validated.MONGODB_URI;
export const authSecret = (): string => validated.AUTH_SECRET;
export const authResendKey = (): string | undefined => validated.AUTH_RESEND_KEY;
export const resendWebhookSecret = (): string | undefined => validated.RESEND_WEBHOOK_SECRET;
export const internalApiKeyBase = (): string => validated.INTERNAL_API_KEY_BASE;
export const internalApiKeySystem = (): string => validated.INTERNAL_API_KEY_SYSTEM;
export const internalApiKeyAdmin = (): string => validated.INTERNAL_API_KEY_ADMIN;
export const turnstileSecretKey = (): string => validated.TURNSTILE_SECRET_KEY ?? TURNSTILE_TEST_SECRET_KEY;
export const heartbeatUrl = (): string | undefined => validated.BETTERSTACK_HEARTBEAT_URL;
export const stubpunchKey = (): string | undefined => (validated.STUBPUNCH_KEY === "" ? undefined : validated.STUBPUNCH_KEY);
