// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { dayOf } from "@/core/format";
import { SERVER_COPY } from "@/core/serverCopy";
import { serveBackend } from "@/test-support/backend";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { drawnOnServer } from "@/test-support/server";

import type { FLLandingBeforeStart, FLLandingResponse } from "@/core/generated/client/types";

const COUNTS: FLLandingResponse["counts"] = { count_saisons: 0, count_schulen: 0, count_spiele: 0, count_tore: 0 };

let landing: FLLandingResponse | undefined;

serveBackend(({ method, path }) => (method === "GET" && path === "/saisons/landing" ? landing : undefined));
// The landing's read declares its tag and lifetime through `next/cache`, which answers only inside Next's cache scope.
doubleNextRequest();

const { default: HomePage } = await import("./page");

/** A season's facts the card's every state shares. */
const SAISON = {
  id: "2028",
  starts_at: "2028-08-31T22:00:00Z",
  forfeit_ergebnis: { sieger_tore: 3, verlierer_tore: 0 },
  points: { kind: "unentschieden", win_points: 3, draw_points: 1, loss_points: 0 },
  teams: [],
} satisfies Omit<FLLandingBeforeStart, "state" | "opening_spiel">;

async function rendered(
  window: FLLandingResponse["bewerbung_window"],
  opensOn: FLLandingResponse["bewerbung_opens_on"] = null,
  saison: FLLandingResponse["saison"] = null,
) {
  landing = { saison, bewerbung_window: window, bewerbung_opens_on: opensOn, counts: COUNTS };
  return drawnOnServer(<HomePage />);
}

const hrefs = (page: HTMLElement): (string | null)[] => [...page.querySelectorAll("a[href]")].map((link) => link.getAttribute("href"));

const paragraphs = (page: HTMLElement): (string | null)[] => [...page.querySelectorAll("p")].map((paragraph) => paragraph.textContent);

// A door to the application form hidden while a window is open loses applications in silence.
describe("the landing's ways to apply", () => {
  it("lead to the form from the hero, the steps' band, the season card and the school's door while a window is open", async () => {
    const page = await rendered({ saison_id: "2028", end: "2028-01-31", starts_at: "2028-08-31T22:00:00Z", registrierung_ends_on: null });
    expect(hrefs(page).filter((href) => href === "/bewerbung")).toHaveLength(4);
  });
});

// A window about to open or closed reads on the band as on the season's Bewerbung card, a sentence with its stop, where
// the form's page heads its status card with the same words and none.
describe("the landing's band while no window is open", () => {
  it("names the day the next one opens", async () => {
    expect(paragraphs(await rendered(null, "2028-01-01"))).toContain(SERVER_COPY.saison.stage.bewerbungOpensOn(dayOf("2028-01-01")));
  });

  it("says that the window is closed", async () => {
    expect(paragraphs(await rendered(null, null))).toContain(SERVER_COPY.saison.stage.bewerbungClosed);
  });
});

// An opening match dated but not timed leaves the countdown counting to the season's start, so without its day no line
// on the page says when the first match is played.
describe("the landing's season card before the start", () => {
  it("names the day of an opening match that holds no time", async () => {
    const opening = { date: "2028-09-08", time: null, anpfiff_at: null, spieltag_position: 1, team1: null, team2: null, sonderereignis: null };
    const page = await rendered(null, null, { ...SAISON, state: "before_start", opening_spiel: opening });
    expect(page.textContent).toContain("Fr., 08.09.");
  });
});

// From the start day a season may hold no result and no match dated ahead, which without a sentence leaves its card a
// title and a chip over nothing.
describe("the landing's season card once running", () => {
  it("says that no result is in yet where it has no match to list", async () => {
    const page = await rendered(null, null, { ...SAISON, state: "running", recent: [], upcoming: [] });
    expect(paragraphs(page)).toContain("Noch keine Ergebnisse.");
  });
});
