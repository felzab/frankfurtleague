// @vitest-environment jsdom
import { expect, it } from "vitest";

import { serveBackend } from "@/test-support/backend";
import { underNext } from "@/test-support/nextContexts";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { drawnOnServer } from "@/test-support/server";

import type { FLSaisonFrameResponse, FLTeamPageResponse } from "@/core/generated/client/types";

const TEAM = "a".repeat(24);

const FRAME = {
  saisons: [{ id: "2027", start_date: "2026-09-01", end_date: "2027-06-30", status: "active" }],
  active_saison_id: "2027",
} satisfies FLSaisonFrameResponse;

const PAGE = {
  team: {
    id: TEAM,
    name: "Goethe",
    shorthand: "GOE",
    full_name: "Goethe-Gymnasium",
    gruppe: "A",
    logo_id: null,
    website_url: null,
    description: "Goethe",
    schulform: null,
    address: { street: "Schulweg", house_number: "1", postcode: "60325", city: "Frankfurt", district: "Westend" },
    austritt: null,
  },
  standing: {
    id: TEAM,
    name: "Goethe",
    shorthand: "GOE",
    platz: 2,
    austritt_type: null,
    logo_id: null,
    statistik: {
      count_cancelled_spiele: 0,
      count_played_spiele: 5,
      siege: 1,
      unentschieden: 0,
      siege_elfmeterschiessen: 1,
      niederlagen_elfmeterschiessen: 1,
      niederlagen: 2,
      tore_scored: 3,
      tore_conceded: 8,
      punkte: 6,
    },
  },
  spiele: [],
  kader: [],
} satisfies FLTeamPageResponse;

serveBackend(({ method, path }) => {
  if (method !== "GET") return undefined;
  if (path === "/saisons/frame") return FRAME;
  if (path === "/saisons/2027/stages") return { stages: [], podium: null };
  return path === `/saisons/2027/teams/${TEAM}` ? PAGE : undefined;
});
doubleNextRequest();

const { default: TeamPage } = await import("./page");

// The harm: a club's own page contradicting the Tabelle, its goals swapped or a shoot-out counted under a win.
it("draws the club's standing as the Tabelle counts it", async () => {
  const page = await drawnOnServer(
    underNext(
      <TeamPage
        params={Promise.resolve({ saison: "2027", team: TEAM })}
        searchParams={Promise.resolve({})}
      />,
      { pathname: `/saisons/2027/teams/${TEAM}` },
    ),
  );

  expect([...page.querySelectorAll("dl dd")].map((value) => value.textContent)).toStrictEqual([
    "2.",
    "Gruppe A",
    "6",
    "5",
    "1-2-2",
    "3:8",
    "Diff. −5",
  ]);
});
