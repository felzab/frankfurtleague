import { describe, expect, it } from "vitest";

import { person, seat } from "@/test-support/subjectFixtures";

import { rolesOf, seatsAt } from "./roles";

describe("the seats at a team page's address", () => {
  /* A seat on the same team next season, and one on another team this season, are seats still, and open nothing at
     this address: a test of the kind alone, or of one segment, lets either in. */
  it("answers the seat on this team in this season alone", () => {
    const here = seat();
    const { roles } = rolesOf(
      person({
        seats: [seat({ saison_id: "2627", saison_status: "future" }), seat({ team_id: "6890a1b2c3d4e5f607250099" }), here],
        spieler: { spieler_id: "6890a1b2c3d4e5f607250077" },
      }),
    );

    expect(seatsAt(roles, here.team_id, here.saison_id).map(({ team_id, saison_id }) => ({ team_id, saison_id }))).toStrictEqual([
      { team_id: here.team_id, saison_id: here.saison_id },
    ]);
  });
});
