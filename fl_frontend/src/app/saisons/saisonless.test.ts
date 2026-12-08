import { describe, expect, it } from "vitest";

import { ROUTES } from "@/core/routes";
import { serveBackend } from "@/test-support/backend";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { thrownRedirect } from "@/test-support/thrownRedirect";

import type { FLSaisonFrameResponse } from "@/core/generated/client/types";

let saisons: FLSaisonFrameResponse["saisons"] = [];

serveBackend(({ method, path }) =>
  method === "GET" && path === "/saisons/frame" ? ({ saisons, active_saison_id: null } satisfies FLSaisonFrameResponse) : undefined,
);
doubleNextRequest();

const { GET: overview } = await import("./route");

const sentTo = async (handler: () => Promise<never>): Promise<string> => (await thrownRedirect(handler())).address;

// The harm: every address naming no season answers through one redirect, and before the first activation a wrong one
// is an error page, or sends „Zur Saison“ back to the landing it was pressed on.
describe("an address naming no season", () => {
  it("leads to the landing while the league has no season", async () => {
    saisons = [];
    expect(await sentTo(overview)).toBe(ROUTES.home.path());
  });

  it("leads to the next planned season while none is active", async () => {
    // The newest first, as the backend serves them.
    saisons = [
      { id: "2028", start_date: "2027-09-01", end_date: "2028-06-30", status: "future" },
      { id: "2027", start_date: "2026-09-01", end_date: "2027-06-30", status: "future" },
    ];
    expect(await sentTo(overview)).toBe(ROUTES.saison.path("2027"));
  });
});
