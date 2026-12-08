import { describe, expect, it } from "vitest";

import { ROUTES } from "@/core/routes";
import { serveBackend } from "@/test-support/backend";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { thrownRedirect } from "@/test-support/thrownRedirect";

import type { FLSaisonFrameResponse } from "@/core/generated/client/types";

serveBackend(({ method, path }) =>
  method === "GET" && path === "/saisons/frame" ? ({ saisons: [], active_saison_id: null } satisfies FLSaisonFrameResponse) : undefined,
);
doubleNextRequest();

const { GET: overview } = await import("./route");

const sentTo = async (handler: () => Promise<never>): Promise<string> => (await thrownRedirect(handler())).address;

// The harm: every address naming no season answers through one redirect, and before the first activation a wrong one
// is an error page.
describe("an address naming no season", () => {
  it("leads to the landing while the league has no season", async () => {
    expect(await sentTo(overview)).toBe(ROUTES.home.path());
  });
});
