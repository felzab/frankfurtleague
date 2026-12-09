import { describe, expect, it } from "vitest";

import { SERVER_COPY } from "@/core/serverCopy";
import { serveBackend } from "@/test-support/backend";
import { doubleNextRequest } from "@/test-support/nextRequest";

import type { FLBewerbungFormResponse, FLLandingResponse } from "@/core/generated/client/types";
import type { MailedState } from "@/kit/MailedPage";
import type { ReactElement } from "react";

const SAISON = "2028";

const FORM: FLBewerbungFormResponse = { schulen: [], taken: [], window: { start: "2027-12-01", state: "running" } };

let running: FLLandingResponse["bewerbung_window"] = null;

serveBackend(({ method, path }) =>
  method !== "GET"
    ? undefined
    : path === "/saisons/landing"
      ? {
          saison: null,
          bewerbung_window: running,
          bewerbung_opens_on: null,
          counts: { count_saisons: 0, count_schulen: 0, count_spiele: 0, count_tore: 0 },
        }
      : path === `/bewerbungen/saisons/${SAISON}/form`
        ? FORM
        : undefined,
);
// The landing's read calls `next/cache`, and the form's read takes the request's trace off `next/headers`.
doubleNextRequest();

const { default: BewerbungRootPage } = await import("./page");

async function state(): Promise<MailedState> {
  return (BewerbungRootPage() as ReactElement<{ page: Promise<MailedState> }>).props.page;
}

// The harm: the footer's one way to applying leads every visitor here, so an address that showed no form while a window
// runs, or failed while none does, loses applications in silence.
describe("the application's address naming no season", () => {
  it("draws the form of the season whose window runs", async () => {
    running = { saison_id: SAISON, end: "2028-01-31", starts_at: "2028-08-31T22:00:00Z", registrierung_ends_on: null };
    expect(await state()).toMatchObject({ state: "question", carry: { saison_id: SAISON } });
  });

  it("draws the closed card while no window runs", async () => {
    running = null;
    expect(await state()).toMatchObject({ state: "end", title: SERVER_COPY.bewerbung.end.closed });
  });
});
