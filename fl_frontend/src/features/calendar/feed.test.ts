import { describe, expect, it } from "vitest";

import { SPIEL } from "@/test-support/spielFixtures";

import { calendarFeed } from "./feed";

import type { FLTeamPageSpiel, FLTeamPageTeam } from "@/core/generated/client/types";

const TEAM: FLTeamPageTeam = {
  address: { street: "Schulweg", house_number: "1", postcode: "60310", district: "Innenstadt", city: "Frankfurt am Main" },
  austritt: null,
  logo_id: null,
  description: "",
  full_name: "Ahorn-Gymnasium",
  gruppe: "A",
  id: "64b000000000000000000003",
  name: "Ahorn",
  schulform: null,
  shorthand: "AHO",
  website_url: null,
};

const DATED: FLTeamPageSpiel = {
  ...SPIEL,
  ansetzung_confirmed: true,
  count_spieltage_in_phase: 3,
  date: "2027-03-13",
  spieltag_position: 1,
  time: "18:00",
  version: 4,
};

const linesOf = (spiel: FLTeamPageSpiel, name: string) =>
  calendarFeed({ team: TEAM, spiele: [spiel] })
    .split("\r\n")
    .filter((line) => line.startsWith(`${name}:`));

describe("a club's calendar feed", () => {
  // The harm: under a changed UID a subscriber's calendar keeps the old date beside the new one, which nobody here sees.
  it("keeps a match's UID when the match moves to another day", () => {
    const moved = { ...DATED, date: "2027-03-20" };
    expect(linesOf(moved, "DTSTART")).not.toStrictEqual(linesOf(DATED, "DTSTART"));
    expect(linesOf(DATED, "UID")).toHaveLength(1);
    expect(linesOf(moved, "UID")).toStrictEqual(linesOf(DATED, "UID"));
  });

  // The harm: a calendar app may skip an event whose SEQUENCE stands still, so a moved match keeps its old date there.
  it("counts a match's SEQUENCE by its version", () => {
    expect(linesOf(DATED, "SEQUENCE")).toStrictEqual(["SEQUENCE:4"]);
  });

  // The harm: a subscriber turns up an hour off, or to a match called off, which nobody here sees.
  it("gives the kick-off in Berlin time, and a match called off as cancelled", () => {
    expect(linesOf(DATED, "DTSTART")).toStrictEqual(["DTSTART:20270313T170000Z"]);
    expect(linesOf(DATED, "STATUS")).toStrictEqual([]);
    expect(linesOf({ ...DATED, sonderereignis: "ausgefallen" }, "STATUS")).toStrictEqual(["STATUS:CANCELLED"]);
  });

  // The harm: a subscriber's calendar shows a match the league later declared lost as called off, though it was played.
  it("keeps a match the league declared lost as it was played", () => {
    expect(linesOf({ ...DATED, sonderereignis: "spielverlust_team2" }, "STATUS")).toStrictEqual([]);
  });
});
