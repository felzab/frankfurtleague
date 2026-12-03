import { describe, expect, it } from "vitest";

import { person, seat, SEAT } from "@/test-support/subjectFixtures";

import { rolesOf, seatsAt } from "./roles";

describe("a subject's seats as Funktionen", () => {
  /* Per seat and never per team: a resolver collapsing one junction row's two seats into one drops
     the second seat. */
  it("answers two seats on one team as two Funktionen naming that one team", () => {
    const { roles } = rolesOf(person({ seats: [seat({ seat: "trainer" }), seat({ seat: "ansprechperson" })] }));

    expect(roles.length).toBe(2);
    expect(new Set(roles.map((role) => (role.kind === "kontakt" ? role.team_id : null)))).toStrictEqual(new Set([SEAT.team_id]));
    expect(new Set(roles.map((role) => (role.kind === "kontakt" ? role.seat : null)))).toStrictEqual(new Set(["trainer", "ansprechperson"]));
  });
});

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

describe("the administration Funktion", () => {
  it("answers the administrator's verdict as the administration Funktion, and nothing without it", () => {
    expect(rolesOf(person({}, true)).roles).toStrictEqual([{ kind: "administration" }]);
    expect(rolesOf(person()).roles).toStrictEqual([]);
  });
});

describe("the pending flag", () => {
  /* Both values: a resolver answering a constant passes whichever single one a case asked about. */
  it("passes the lookup's flag through unchanged", () => {
    expect(rolesOf(person({ unconfirmed: true })).unconfirmed).toBe(true);
    expect(rolesOf(person({ unconfirmed: false })).unconfirmed).toBe(false);
  });
});
