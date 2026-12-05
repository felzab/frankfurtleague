import { describe, expect, it } from "vitest";

import { ROUTES } from "@/core/routes";
import { answerTheLookup } from "@/test-support/authDoubles";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";
import { thrownRedirect } from "@/test-support/thrownRedirect";

// No answer of its own, since the route reads nothing beyond the session's lookup.
const backend = serveBackend();
// A granted address signed in by a typed code holds the grant but is no administrator's session, which takes a
// passkey's sign-in.
const GRANTED_BY_CODE = {
  email: "vorstand@example.org",
  records: { admin_tier: "administration", granted_since: "2026-01-01T00:00:00Z" },
} as const;
signedInRequest(GRANTED_BY_CODE);
const { GET } = await import("./route");

const sentTo = async (): Promise<string> => (await thrownRedirect(GET())).address;

const lookedUp = () => backend.served.filter(({ path }) => path === "/identity/subject").map(({ body }) => body);

// What `/area` decides beyond `landingTargetOf` and `owesSignInStep`, which hold their own cases.
describe("/area", () => {
  // Sent on to its places, the session would open a person's pages while it owes the administrator's step: the one case
  // holding that the route asks `owesSignInStep` at all.
  it("sends a granted address's session the administration refuses to the sign-in's landing", async () => {
    expect(await sentTo()).toBe(ROUTES.signInLanding.path());
  });

  // A throw here would be a bare error page outside every frame, where the chooser fails into the person frame's card.
  it("sends a lookup that failed to the chooser", async () => {
    // The session signed in before the case; from here the backend fails the lookup.
    answerTheLookup(() => null);
    expect(await sentTo()).toBe(ROUTES.areaRoles.path());
    // The failure was the signed-in session's lookup, which the backend failed, and no other read's.
    expect(lookedUp()).toStrictEqual([{ email: GRANTED_BY_CODE.email }]);
    expect(backend.sent).toStrictEqual([]);
  });
});
