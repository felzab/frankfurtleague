// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { serveBackend } from "@/test-support/backend";
import { underNext } from "@/test-support/nextContexts";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { drawnOnServer } from "@/test-support/server";

import type { FLSaisonFrameResponse, FLTeamPageResponse } from "@/core/generated/client/types";

const TEAM_ID = "64b000000000000000000003";

const FRAME = {
  saisons: [{ id: "2027", start_date: "2026-09-01", end_date: "2027-06-30" }],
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
    description: "",
    website_url: null,
  },
  standing: {
    id: TEAM_ID,
    name: "Ahorn",
    shorthand: "AHO",
    platz: 1,
    austritt_type: null,
    statistik: {
      count_cancelled_spiele: 0,
      count_played_spiele: 11,
      siege: 5,
      unentschieden: 4,
      siege_elfmeterschiessen: 3,
      niederlagen_elfmeterschiessen: 1,
      niederlagen: 2,
      tore_scored: 20,
      tore_conceded: 10,
      punkte: 22,
    },
  },
  elfmeterschiessen_in_gruppenphase: false,
  spiele: [],
  kader: [],
};

let served = PAGE;

serveBackend(({ method, path }) => {
  if (method !== "GET") return undefined;
  if (path === "/saisons/frame") return FRAME;
  return path === `/saisons/2027/teams/${TEAM_ID}` ? served : undefined;
});
doubleNextRequest();

const { default: TeamPage } = await import("./page");

// The harm: a club's record counting other results than its row of the Tabelle.
describe("the club page's record", () => {
  it.each([
    { inGruppenphase: false, record: "5-4-2" },
    { inGruppenphase: true, record: "5-3-1-2" },
  ])("reads $record with the season's group flag $inGruppenphase", async ({ inGruppenphase, record }) => {
    served = { ...PAGE, elfmeterschiessen_in_gruppenphase: inGruppenphase };
    const page = await drawnOnServer(
      underNext(
        <TeamPage
          params={Promise.resolve({ saison: "2027", team: TEAM_ID })}
          searchParams={Promise.resolve({})}
        />,
        { pathname: `/saisons/2027/teams/${TEAM_ID}` },
      ),
    );

    expect([...page.querySelectorAll("dd")].map((line) => line.textContent)).toContain(record);
  });
});
