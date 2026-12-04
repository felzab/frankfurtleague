import { NextResponse } from "next/server";

import { getRequestPasskeyStep } from "./core/auth/landing";
import { sessionCookieOf } from "./core/auth/library";
import { RETURN_PARAMETER, withReturnAddress } from "./core/auth/returnAddress";
import { slideSession } from "./core/auth/session";
import { MAILED_LINK_PAGES, swapMailedLinkToken } from "./core/mailedLink";
import { ROUTES } from "./core/routes";

import type { NextRequest } from "next/server";

/** No per-request nonce CSP here, the edge setting the one policy, so the matcher stays off every public load. */
export async function proxy(req: NextRequest): Promise<NextResponse> {
  // First, so the token has left the address before a page, the sign-in or a script reads it.
  const page = MAILED_LINK_PAGES.find((path) => req.nextUrl.pathname === path);
  const swapped = page === undefined ? null : swapMailedLinkToken(req, page);
  if (swapped !== null) return swapped;

  // Optimistic, as Next and the library document a proxy's check: the cookie alone, every verdict past it a guard's,
  // and a server action let through to its lane's guard, which answers on the form so what was typed stays.
  const holdsCookie = sessionCookieOf(req.headers) !== null;
  if (!holdsCookie && inArea(req.nextUrl.pathname) && !isServerAction(req)) return turnAway(req, ROUTES.signIn.path());

  let stored = false;
  try {
    // Only here does a reader's cookie slide with its row, a page render's read refreshing nothing.
    if (holdsCookie) stored = await slideSession(req.headers);
  } catch {
    // A store that did not answer signs nobody out: the page's own guard reads it again and fails
    // into its area's error boundary, which renders nothing it guards.
  }

  // Before anything renders, as Next's authentication guide redirects a signed-in visitor; the landing ends a session
  // no lane serves, so the next slide finds no row and this cannot loop.
  if (stored && isPageLoad(req, ROUTES.signIn.path())) return toLanding(req);

  // A page that would otherwise paint its frame and then redirect; the landing sends here only a session holding a step.
  if (isPageLoad(req, ROUTES.signInPasskey.path()) && (await holdsNoPasskeyStep(req))) return toLanding(req);

  return NextResponse.next();
}

/** A page load of `path`, never its form's server action, which posts to the same address. */
function isPageLoad(req: NextRequest, path: string): boolean {
  return req.method === "GET" && req.nextUrl.pathname === path;
}

/**
 * A server action's POST, which a redirect would have the action's `fetch` replay as a POST it cannot read; the method
 * with the header, so a GET carrying the header by chance is still a page load.
 */
function isServerAction(req: NextRequest): boolean {
  return req.method === "POST" && req.headers.has("next-action");
}

async function holdsNoPasskeyStep(req: NextRequest): Promise<boolean> {
  try {
    return (await getRequestPasskeyStep(req.headers)) === null;
  } catch {
    // As the slide's: the page reads it again and fails into its error boundary.
    return false;
  }
}

/** The landing, the address the request asked to return to carried where the allowlist holds it. */
function toLanding(req: NextRequest): NextResponse {
  const landing = withReturnAddress(ROUTES.signInLanding.path(), req.nextUrl.searchParams.get(RETURN_PARAMETER));
  return NextResponse.redirect(new URL(landing, req.nextUrl));
}

function turnAway(req: NextRequest, destination: string): NextResponse {
  // The page asked for rides the sign-in only where the allowlist holds it, so a mailed link keeps its target.
  const returnTo = withReturnAddress(destination, `${req.nextUrl.pathname}${req.nextUrl.search}`);
  return NextResponse.redirect(new URL(returnTo, req.nextUrl));
}

/** The signed-in pages' first segments, which the matcher's sources spell again. */
const AREAS = ["/area", "/admin", "/account"] as const;

function inArea(pathname: string): boolean {
  return AREAS.some((area) => pathname === area || pathname.startsWith(`${area}/`));
}

export const config = {
  // A source is a literal Next reads at build time, so the areas are spelled here rather than read from `AREAS`; Next
  // tests the raw path and its decoded spelling both, so an escaped one is matched too.
  matcher: [
    // Next strips the prefetch header before the proxy runs, so only the matcher can keep a prefetch from sliding.
    {
      source: "/(area|admin|account)/:path*",
      missing: [
        // No `value`, so it matches the `1`, `2` and `3` Next's segment cache sends; a full prefetch, a link's
        // `prefetch={true}`, sends none and runs the proxy.
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
    // Save a prefetch carrying no session cookie: the cookie check turns it away before any read, so a visitor
    // holding none is sent to sign-in rather than shown the prefetched frame.
    {
      source: "/(area|admin|account)/:path*",
      has: [{ type: "header", key: "next-router-prefetch" }],
      // A matcher holds literals, so the name is matched on its suffix, of any prefix: a foreign cookie bearing it
      // skips the proxy, and its prefetched frame paints until the page's guard sends it on.
      missing: [{ type: "header", key: "cookie", value: ".*\\.session_token=.*" }],
    },
    {
      source: "/(area|admin|account)/:path*",
      has: [{ type: "header", key: "purpose", value: "prefetch" }],
      missing: [{ type: "header", key: "cookie", value: ".*\\.session_token=.*" }],
    },
    // `MAILED_LINK_PAGES` and `TOKEN_PARAMETER`, spelled as the matcher's literals; Next's `has` reads an empty query
    // value as absent, so an empty `token` runs no proxy.
    {
      source: "/(erasure|registrierung|confirm/address|confirm/kontakt|confirm/schiedsrichter|confirm/spieler)",
      has: [{ type: "query", key: "token" }],
    },
    {
      source: "/signin/:path*",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
