import "server-only";

import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { frontend_config } from "./config";
import { ROUTES, TOKEN_PARAMETER } from "./routes";
import { HOUR_MS } from "./timeUnits";

import type { NextRequest } from "next/server";

const MAILED_LINK_ROUTES = [
  ROUTES.accountErasure,
  ROUTES.registrierung,
  ROUTES.addressChangeConfirmation,
  ROUTES.kontaktConfirmation,
  ROUTES.schiedsrichterConfirmation,
  ROUTES.registrierungConfirmation,
] as const;

/** A row of the table below, the only page `mailedLinkTo` builds a link to. */
export type MailedLinkRoute = (typeof MAILED_LINK_ROUTES)[number];

/**
 * Every page whose address carries a token, a mailed link's or a team's registration link handed on. Each carries a
 * live token that the browser's history, a referrer, the sign-in's return address or Turnstile's script would otherwise
 * keep or pass on. The proxy swaps the token for a cookie on the first request, so no address such a page renders
 * under holds it. The proxy's `config` spells the same paths in its matcher, which takes literals alone.
 */
export const MAILED_LINK_PAGES: readonly string[] = MAILED_LINK_ROUTES.map((route) => route.path());

/** One name for every page: each page's cookie is bound to that page's path, so no page reads another's token. */
const MAILED_LINK_COOKIE = "mailed_link";

/**
 * Long enough for the sign-in a link may wait on; the mail's own link stays valid past it. The privacy notice
 * states the hour.
 */
export const MAILED_LINK_HOURS = 1;

/**
 * A redirect to `page` with the token moved into its cookie, `null` where none came. A repeated parameter is no link and
 * deletes an earlier link's cookie; an empty one never arrives, since Next's matcher reads an empty value as absent.
 */
export function swapMailedLinkToken(req: NextRequest, page: string): NextResponse | null {
  const tokens = req.nextUrl.searchParams.getAll(TOKEN_PARAMETER);
  if (tokens.length === 0) return null;

  const answer = NextResponse.redirect(new URL(page, req.nextUrl));
  const [token] = tokens;
  if (tokens.length !== 1 || token === undefined) {
    answer.cookies.delete({ name: MAILED_LINK_COOKIE, path: page });
    return answer;
  }

  answer.cookies.set(MAILED_LINK_COOKIE, token, {
    httpOnly: true,
    // Never `strict`: the cookie is set on a redirect a click in a mail program starts, and a browser sends no
    // `strict` cookie down a redirect chain another site began, so the page would read nothing.
    sameSite: "lax",
    path: page,
    // In seconds, the unit a cookie's `Max-Age` takes.
    maxAge: (MAILED_LINK_HOURS * HOUR_MS) / 1000,
    // As the sign-in library decides its own cookies'.
    secure: new URL(frontend_config.AUTH_URL).protocol === "https:",
  });
  return answer;
}

/** The token the proxy took out of the requested page's address, or `null` where no link brought one. */
export async function mailedLinkToken(): Promise<string | null> {
  const token = (await cookies()).get(MAILED_LINK_COOKIE)?.value;
  return token === undefined || token === "" ? null : token;
}

/**
 * Called by the act completing the link, never the page, since only an action may write a cookie: a later visitor of a
 * shared browser meets no earlier person's link, as the privacy notice promises.
 */
export async function forgetMailedLink(page: string): Promise<void> {
  (await cookies()).delete({ name: MAILED_LINK_COOKIE, path: page });
}
