import "server-only";

import { sendToBackend } from "./api";
import { DRY_RUN } from "./dryRun";

import type { FetchOptions } from "./api";

/**
 * What a generated call may add to its request: everything `sendToBackend` takes but the tier, whether it writes and
 * whether it is an hourly pass, which the operation's `security`, `x-safe` or `x-safe-when`, and `x-pass` fix.
 */
type CallOptions = Omit<FetchOptions, "authType" | "readOnly" | "pass">;

type Tier = FetchOptions["authType"];

function send<T>(tier: Tier, url: string, options: CallOptions | undefined, readOnly: boolean, pass = false): Promise<T> {
  return sendToBackend<T>(url, {
    ...options,
    authType: tier,
    ...(readOnly ? { readOnly } : {}),
    ...(pass ? { pass } : {}),
  });
}

/** Whether the URL asks for the dry run; the base only parses a path. */
const isDryRun = (url: string): boolean => new URL(url, "http://backend.invalid").searchParams.get(DRY_RUN) === "true";

// One export per tier and kind of call, each a function of its own: Orval reads a mutator's parameters from its
// source, and a factory's returned function would read as one parameter.
export const baseKeyTransport = <T>(url: string, options?: CallOptions): Promise<T> => send<T>("base", url, options, false);
export const baseKeyReadTransport = <T>(url: string, options?: CallOptions): Promise<T> => send<T>("base", url, options, true);
export const systemKeyTransport = <T>(url: string, options?: CallOptions): Promise<T> => send<T>("system", url, options, false);
export const systemKeyReadTransport = <T>(url: string, options?: CallOptions): Promise<T> => send<T>("system", url, options, true);
export const systemKeyPassTransport = <T>(url: string, options?: CallOptions): Promise<T> => send<T>("system", url, options, false, true);
export const adminKeyTransport = <T>(url: string, options?: CallOptions): Promise<T> => send<T>("admin", url, options, false);
export const adminKeyReadTransport = <T>(url: string, options?: CallOptions): Promise<T> => send<T>("admin", url, options, true);
export const adminKeyDryRunTransport = <T>(url: string, options?: CallOptions): Promise<T> => send<T>("admin", url, options, isDryRun(url));

type QueryValue = string | number | boolean;

/**
 * Orval's query builder, which would send a null value as the string "null": an absent or null value is left out, so
 * its parameter takes its default.
 */
export const serializeQuery = (params: Readonly<Record<string, QueryValue | null | undefined>> | undefined): string => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value !== null && value !== undefined) query.append(key, String(value));
  }

  return query.toString();
};
