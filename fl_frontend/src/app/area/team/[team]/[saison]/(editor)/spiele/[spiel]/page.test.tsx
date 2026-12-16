// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { serveBackend } from "@/test-support/backend";
import { renderUnderNext } from "@/test-support/nextContexts";
import { signedInRequest } from "@/test-support/session";
import { seat } from "@/test-support/subjectFixtures";

import type { FLAufstellungResponse } from "@/core/generated/client/types";

const TEAM = "6890a1b2c3d4e5f607250012";
const SPIEL = "6890a1b2c3d4e5f607250021";
const PUPIL = "6890a1b2c3d4e5f607250031";

// A match owing no line-up, such as one against a club that has left, served no marks before the lock.
const AUFSTELLUNG: FLAufstellungResponse = {
  spiel: {
    spiel_id: SPIEL,
    saison_id: "2027",
    date: "2026-11-14",
    time: "16:00:00",
    spielort: { spielort_id: "6890a1b2c3d4e5f607250041", name: "Halle Ost", maps_query: "Halle Ost, Frankfurt" },
    team1: { team_id: "6890a1b2c3d4e5f607250011", name: "Ahorn", shorthand: "AHO" },
    team2: { team_id: TEAM, name: "Eiche", shorthand: "EIC" },
    saison_phase: "gruppenphase",
    spieltag_position: 2,
    count_spieltage_in_phase: 5,
    for_third_place: false,
    sonderereignis: null,
  },
  team_id: TEAM,
  kader: [{ spieler_id: PUPIL, first_name: "Lea", last_name: "Bauer", nummer: "7", position: null, rolle: null, is_nachnominiert: false }],
  named: [],
  formation: "4-4-2",
  spieler: [{ spieler_id: PUPIL, starts: true, slot: 0 }],
  version: 3,
  marks: null,
  saison_status: "active",
  last: null,
};
serveBackend(({ method, path }) => {
  if (method !== "GET") return undefined;
  if (path === `/aufstellungen/spiele/${SPIEL}/teams/${TEAM}`) return AUFSTELLUNG;
  return path === "/account/einwilligungen"
    ? { seats: [], bewerbungen: [], registrierungen: [], schiedsrichter: [], spieler: null }
    : undefined;
});
signedInRequest({ email: "pia@example.org", records: { seats: [seat({ team_id: TEAM, saison_id: "2027", saison_status: "active" })] } });

beforeEach(() => {
  // A rail's width, where a spot's list opens as a pop-over: jsdom has none of the observers the phone's sheet uses.
  vi.spyOn(window, "matchMedia").mockImplementation((media) => Object.assign(new EventTarget(), { media, matches: true }) as MediaQueryList);
});

const { default: AufstellungPage } = await import("./page");

// The harm: a stored line-up unreadable to its club behind a card saying the match has no hour yet.
describe("the line-up of a match owing none", () => {
  it("stands on the pitch under the match's day, hour and ground, asking for nothing", async () => {
    renderUnderNext(
      await AufstellungPage({
        params: Promise.resolve({ team: TEAM, saison: "2027", spiel: SPIEL }),
        searchParams: Promise.resolve({}),
      }),
      { pathname: "/area/team/team/2027/spiele/spiel", params: {} },
    );

    expect(screen.getByRole("button", { name: /Lea Bauer/ })).toBeTruthy();
    const slot = COPY.shared.line([COPY.spielplan.when("2026-11-14", "16:00:00"), { record: "Halle Ost" }]);
    expect(screen.getByText((text) => text.endsWith(slot))).toBeTruthy();
  });
});
