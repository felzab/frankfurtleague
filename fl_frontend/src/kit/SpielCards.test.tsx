// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { renderUnderNext } from "@/test-support/nextContexts";

import { SpielCards } from "./SpielCards";

// The harm: a matchday's head a rung too low, so a screen reader's outline skips from the page's title to a third level
// with no second between, and nothing on screen shows it.
it("heads each of a club's matchdays on the rung under the page's title", () => {
  const head = COPY.shared.spieltag(1);
  const spiel = {
    id: "6890a1b2c3d4e5f607250021",
    when: COPY.spielplan.when(null, null),
    team1: { name: { record: "Heim" }, plaque: { record: "HEI" } },
    team2: { name: { record: "Gast" }, plaque: { record: "GAS" } },
  };
  renderUnderNext(<SpielCards groups={[{ head, spiel }]} />);

  expect(screen.getAllByRole("heading").map((heading) => [heading.tagName, heading.textContent])).toStrictEqual([["H2", head]]);
});
