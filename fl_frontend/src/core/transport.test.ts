import { expect, it } from "vitest";

import { serveBackend } from "@/test-support/backend";

// Every call answered with an empty body: the cases judge what the client made of each request, not its answer.
const backend = serveBackend(() => ({}));

const { serializeQuery } = await import("./transport");
const sdk = await import("./generated/client/sdk");
const { requestWriteMayStand, runWithRequestScope, setRequestActor } = await import("./requestScope");

/* Every generated call's query passes through here: a null sent as "null" would filter on that word. */
it("leaves an absent value out", () => {
  expect(serializeQuery({ q: "Gymnasium", page: 2, empty: null, open: undefined })).toBe("q=Gymnasium&page=2");
});

const SPIEL_ID = "6890a1b2c3d4e5f607510001";
const SPIEL = {} as Parameters<typeof sdk.spielePatchSpiel>[1];
const BAN = {} as Parameters<typeof sdk.banListPostBanListEntry>[0];

/** An administrator the request acts for, which the backend refuses an admin-tier call without. */
const ACTOR = { email: "vorstand@example.org", lane: "admin", authTime: 0, factor: "passkey" } as const;

/* Nothing else fails where the contract's word on a call misses the write test: a read sent as a write clears the
   site's cache for every visitor. */
it.each([
  ["a write", () => sdk.spielePatchSpiel(SPIEL_ID, SPIEL, {}), true],
  ["a write's dry run", () => sdk.banListPostBanListEntry(BAN, { dry_run: true }), false],
  ["a base-tier read over POST", () => sdk.registrierungenPostInvitationView({ token: "t" }), false],
  ["a system-tier read over POST", () => sdk.identityGetSubject({ email: "a@schule.example.org" }), false],
  ["an admin-tier read over POST", () => sdk.identityGetErasureView({ email: "a@schule.example.org" }), false],
])("sends %s as its operation's contract states", async (_, send, standing) => {
  const mayStand = await runWithRequestScope({ traceId: "0".repeat(31) + "1" }, async () => {
    setRequestActor(ACTOR);
    await send();
    return requestWriteMayStand();
  });

  expect(backend.sent, "the call never reached the backend, so the scope judged nothing sent").toHaveLength(1);
  expect(mayStand).toBe(standing);
});
