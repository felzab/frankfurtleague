import { COPY } from "./copy/shared";

export const TURNSTILE_FIELD = "cf-turnstile-response";

/**
 * How long a press waits for a token and the server for Cloudflare's verdict over both its attempts, the bound of
 * Cloudflare's own example: https://developers.cloudflare.com/turnstile/get-started/server-side-validation/.
 */
export const BOT_CHECK_WAIT_MS = 10_000;

/**
 * The refusal a judged token answers, whatever Cloudflare judged, so it says nothing about an address;
 * and the widget's answer to a press while it shows its own click.
 */
export const CONFIRM_HUMAN = COPY.shared.botCheck;
