// @vitest-environment jsdom
import { within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { underNext } from "@/test-support/nextContexts";
import { drawnOnServer } from "@/test-support/server";

import { ListPage } from "./ListPage";
import { OverviewCards } from "./OverviewCards";
import { SpielCards } from "./SpielCards";

describe("a card of open work holding more than five rows", () => {
  // The harm: the card's count stops saying how many are open once the rows are cut to five.
  it("shows the count of all of them over the five it draws", async () => {
    const TITLE = COPY.page.spiele;
    const landed = await drawnOnServer(
      underNext(
        <ListPage head={{ scope: "saison", title: { route: "spielplan" } }}>
          <OverviewCards
            cards={[
              {
                id: "dates",
                title: TITLE,
                rows: Array.from({ length: 15 }, (_, index) => ({
                  id: String(index),
                  href: "/",
                  name: { record: `Spiel ${String(index + 1)}` },
                })),
              },
            ]}
          />
        </ListPage>,
      ),
    );

    const card = within(landed).getByRole("heading", { name: TITLE }).closest("section") as HTMLElement;
    expect(within(card).getByText("15")).toBeDefined();
  });
});

describe("one club's matches under their matchdays", () => {
  // The harm: a matchday's head a rung too low, so a screen reader's outline skips from the page's title to a third
  // level with no second between, and nothing on screen shows it.
  it("heads each matchday on the rung under the page's title", async () => {
    const head = COPY.shared.spieltag(1);
    const spiel = {
      id: "6890a1b2c3d4e5f607250021",
      when: COPY.spielplan.when(null, null),
      team1: { name: { record: "Heim" }, plaque: { record: "HEI" } },
      team2: { name: { record: "Gast" }, plaque: { record: "GAS" } },
    };
    const landed = await drawnOnServer(
      underNext(
        <ListPage head={{ scope: "area", title: { route: "teamSpiele" } }}>
          <SpielCards groups={[{ head, spiel }]} />
        </ListPage>,
      ),
    );

    expect(landed.querySelector("h2")?.textContent).toBe(head);
    expect(landed.querySelector("h3")).toBeNull();
  });
});
