import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * The secret files a test run reads, by the file name the config reads each under, plainly test values and never a
 * credential's shape, the others absent, which the config reads as unset.
 */
export const TEST_SECRETS = {
  auth_secret: "fabricated-test-secret-not-a-credential",
  internal_api_key_base: "fabricated-base-not-a-credential",
  internal_api_key_system: "fabricated-system-not-a-credential",
  internal_api_key_admin: "fabricated-admin-not-a-credential",
} as const;

/**
 * A directory named by the runner's main process, so two runs on one machine never share one, which a test reads as
 * `process.env.SECRETS_DIR`, since in a worker this module names the worker's own process instead.
 */
const SECRETS_DIR = join(tmpdir(), `fl-frontend-test-secrets-${String(process.pid)}`);

/**
 * Every name the real config reads, set so that none the shell sets reaches it, and held here so the helpers serving
 * these addresses read the one value the config does.
 */
export const TEST_ENVIRONMENT = {
  SKIP_ENV_VALIDATION: "true",
  SECRETS_DIR,
  API_URL: "http://backend.test",
  AUTH_URL: "http://localhost:3000",
  // The local stack's, under which no mail reaches the provider.
  APP_ENV: "local",
  // Empty reads as unset, as a build handed no version does.
  APP_VERSION: "",
  RESTORE_HOLD: "off",
  // Unset, as a host naming no account: the request mails leave the transfer out.
  KOSTENBEITRAG_IBAN: "",
  // Unset, and no key beside it: the site sells no ticket.
  STUBPUNCH_URL: "",
  // Cloudflare's published site key that passes every visitor (https://developers.cloudflare.com/turnstile/troubleshooting/testing/).
  TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
} as const;

/** Writes the run's secret files, as Vitest's `globalSetup` runs it once before any test file. */
export function setup(): void {
  mkdirSync(SECRETS_DIR, { recursive: true });
  for (const [file, value] of Object.entries(TEST_SECRETS)) writeFileSync(join(SECRETS_DIR, file), value);
}

/** Removes the run's secret files once every test file has run. */
export function teardown(): void {
  rmSync(SECRETS_DIR, { recursive: true, force: true });
}
