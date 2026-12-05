import { describe, expect, it } from "vitest";

import { currentOf } from "./navPlace";

// The account menu's layout stands above a team's address, so a place read there would land on the first of a person's
// team places wherever they are.
describe("the place a page lies under", () => {
  const PLACES = ["/area/team/ahorn/2027", "/area/team/ahorn/2026", "/area/team/weide/2027", "/admin"] as const;

  it("is none where the path lies under no place", () => {
    expect(currentOf("/account/security", PLACES)).toBeNull();
  });
});
