import "client-only";

/** The sign-in library's own sign-out, on its catch-all route. */
const SIGN_OUT_ENDPOINT = "/api/auth/sign-out";

/**
 * The library's documented `POST /sign-out`, which renders no page, where a cookie a server action deletes renders the
 * page it came from again; a plain `fetch`, so no frame offering the sign-out loads the library's client.
 */
export async function signOut(): Promise<boolean> {
  // A body, as the endpoint reads one; same-origin, so the browser sends the `Origin` the library's check compares.
  const answer = await fetch(SIGN_OUT_ENDPOINT, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  return answer.ok;
}
