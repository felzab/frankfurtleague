// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { serveBackend } from "@/test-support/backend";
import { underNext } from "@/test-support/nextContexts";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { drawnOnServer } from "@/test-support/server";

import type { FLSaisonFrameResponse, FLTeamPageResponse } from "@/core/generated/client/types";

const TEAM_ID = "64b000000000000000000003";

const FRAME = {
  saisons: [{ id: "2027", start_date: "2026-09-01", end_date: "2027-06-30", status: "active" }],
  active_saison_id: "2027",
} satisfies FLSaisonFrameResponse;

const PAGE: FLTeamPageResponse = {
  team: {
    id: TEAM_ID,
    name: "Ahorn",
    full_name: "Ahornschule",
    shorthand: "AHO",
    gruppe: "A",
    schulform: null,
    address: { street: "Ahornweg", house_number: "1", postcode: "60311", city: "Frankfurt am Main", district: "" },
    austritt: null,
    logo_id: null,
    description: "",
    website_url: null,
  },
  standing: {
    id: TEAM_ID,
    name: "Ahorn",
    shorthand: "AHO",
    platz: 1,
    austritt_type: null,
    logo_id: null,
    statistik: {
      count_cancelled_spiele: 0,
      count_played_spiele: 4,
      siege: 0,
      unentschieden: 1,
      siege_elfmeterschiessen: 1,
      niederlagen_elfmeterschiessen: 1,
      niederlagen: 1,
      tore_scored: 3,
      tore_conceded: 4,
      punkte: 4,
    },
  },
  spiele: [],
  kader: [],
};

serveBackend(({ method, path }) => {
  if (method !== "GET") return undefined;
  if (path === "/saisons/frame") return FRAME;
  return path === `/saisons/2027/teams/${TEAM_ID}` ? PAGE : undefined;
});
doubleNextRequest();

const { default: TeamPage } = await import("./page");

// The harm: a match a shoot-out decided missing from a club's record, which then counts fewer matches than it played.
describe("the club page's record", () => {
  it("counts a draw, a shoot-out won and one lost as drawn", async () => {
    const page = await drawnOnServer(
      underNext(
        <TeamPage
          params={Promise.resolve({ saison: "2027", team: TEAM_ID })}
          searchParams={Promise.resolve({})}
        />,
        { pathname: `/saisons/2027/teams/${TEAM_ID}` },
      ),
    );

    expect([...page.querySelectorAll("dd")].map((line) => line.textContent)).toContain("0-3-1");
  });
});
