import { describe, expect, it } from "vitest";

import { SERVER_COPY } from "@/core/serverCopy";
import { serveBackend } from "@/test-support/backend";
import { doubleNextRequest } from "@/test-support/nextRequest";

import type { FLLandingResponse } from "@/core/generated/client/types";
import type { MailedState } from "@/kit/MailedPage";
import type { ReactElement } from "react";

serveBackend(({ method, path }) =>
  method === "GET" && path === "/saisons/landing"
    ? ({
        saison: null,
        bewerbung_window: null,
        bewerbung_opens_on: null,
        counts: { count_saisons: 0, count_schulen: 0, count_spiele: 0, count_tore: 0 },
      } satisfies FLLandingResponse)
    : undefined,
);
// The landing's read calls `next/cache`, and the form's read takes the request's trace off `next/headers`.
doubleNextRequest();

const { default: BewerbungRootPage } = await import("./page");

// The harm: the footer's one way to applying leads every visitor here, so an address that failed while no window
// runs would show them an error page where the opening day stands.
describe("the application's address naming no season", () => {
  it("draws the closed card while no window runs", async () => {
    const { props } = (await BewerbungRootPage()) as ReactElement<MailedState>;
    expect(props).toMatchObject({ state: "end", title: SERVER_COPY.bewerbung.end.closed });
  });
});
