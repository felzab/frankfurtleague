import { describe, expect, it } from "vitest";

import { ROUTES } from "@/core/routes";
import { serveBackend } from "@/test-support/backend";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { thrownRedirect } from "@/test-support/thrownRedirect";

import type { FLSaisonFrameResponse } from "@/core/generated/client/types";

let active: string | null = null;

serveBackend(({ method, path }) =>
  method === "GET" && path === "/saisons/frame" ? ({ saisons: [], active_saison_id: active } satisfies FLSaisonFrameResponse) : undefined,
);
doubleNextRequest();

const { GET: spielplan } = await import("./route");

const sentTo = async (handler: () => Promise<never>): Promise<string> => (await thrownRedirect(handler())).address;

// The harm: every address naming no season answers through one redirect, and a throw on a league without a season is
// an error page where the landing was meant.
describe("an address naming no season", () => {
  it("leads to the landing while the league has no season", async () => {
    active = null;
    expect(await sentTo(spielplan)).toBe(ROUTES.home.path());
  });
});
