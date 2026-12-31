// @vitest-environment jsdom
import { expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { serveBackend } from "@/test-support/backend";
import { underNext } from "@/test-support/nextContexts";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { drawnOnServer } from "@/test-support/server";
import { side, SPIEL } from "@/test-support/spielFixtures";

import type { FLSaisonFrameResponse, FLTeamPageResponse } from "@/core/generated/client/types";

const TEAM = "a".repeat(24);

const FRAME = {
  saisons: [
    { id: "2027", start_date: "2026-09-01", end_date: "2027-06-30", status: "active" },
    { id: "2025", start_date: "2024-09-01", end_date: "2025-06-30", status: "past" },
  ],
  active_saison_id: "2027",
  oldest_kept_saison_id: "2026",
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

/** A season whose people are deleted, its squad still serving a pupil who plays on. */
const PAGE_2025 = {
  ...PAGE,
  spiele: [
    {
      ...SPIEL,
      saison_id: "2025",
      team1: side(TEAM, "Goethe", { tore: 3 }),
      team2: side("b".repeat(24), "Eiche", { tore: 1 }),
      spieltag_position: 1,
      count_spieltage_in_phase: 3,
      version: 0,
    },
  ],
  kader: [
    {
      first_name: "Wraxlington",
      last_name: "Muster",
      nummer: "7",
      position: null,
      rolle: null,
      photo_id: null,
    },
  ],
} satisfies FLTeamPageResponse;

serveBackend(({ method, path }) => {
  if (method !== "GET") return undefined;
  if (path === "/saisons/frame") return FRAME;
  if (path === "/saisons/2027/stages") return { stages: [], podium: null };
  if (path === "/saisons/2025/stages") return { stages: [], podium: null };
  if (path === `/saisons/2025/teams/${TEAM}`) return PAGE_2025;
  return path === `/saisons/2027/teams/${TEAM}` ? PAGE : undefined;
});
doubleNextRequest();

const { default: TeamPage } = await import("./page");

const drawn = (saison: string) =>
  drawnOnServer(
    underNext(
      <TeamPage
        params={Promise.resolve({ saison, team: TEAM })}
        searchParams={Promise.resolve({})}
      />,
      { pathname: `/saisons/${saison}/teams/${TEAM}` },
    ),
  );

// The harm: a club's own page contradicting the Tabelle, its goals swapped or a shoot-out counted under a win.
it("draws the club's standing as the Tabelle counts it", async () => {
  const page = await drawn("2027");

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

// The harm: a pupil of a season long over still named on its page, past the day the privacy notice says they are gone.
it("draws the matches and no pupil of a season whose people are deleted", async () => {
  const page = await drawn("2025");

  expect(page.textContent).toContain("Eiche");
  expect(page.textContent).not.toContain("Wraxlington");
  expect(page.textContent).toContain(COPY.shared.empty.deleted);
});
