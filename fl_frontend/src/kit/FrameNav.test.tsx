// @vitest-environment jsdom
import { Suspense } from "react";

import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { renderUnderNext, underNext } from "@/test-support/nextContexts";
import { drawnOnServer } from "@/test-support/server";

import { BandStart, BarPlaces, counterpart, MenuScope, RailEntries, SaisonScope } from "./FrameNav";

import type { NextContexts } from "@/test-support/nextContexts";
import type { RailGroup, Saisons } from "./FrameNav";

/** The address a case renders the menus at: its path, and the season and team its segments name. */
const address = { path: "", saison: undefined as string | undefined, team: undefined as string | undefined };

/** Next's navigation at `address` as it stands at each render, a rerender's included. */
function atAddress(): NextContexts {
  const params = Object.fromEntries(Object.entries({ saison: address.saison, team: address.team }).filter(([, value]) => value !== undefined));
  return { pathname: address.path, params };
}

// jsdom lays nothing out, so it sees nothing come into view, which is how React Aria's sheet knows it has slid in.
beforeEach(() => {
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
});

const GROUPS: RailGroup[] = [
  { entries: [{ id: "overview", label: ROUTES.adminOverview.title, saison: "adminOverview", icon: "overview" }] },
  {
    entries: [
      { id: "saisons", label: ROUTES.adminSaisons.title, href: ROUTES.adminSaisons.path(), icon: "saisons" },
      { id: "spiele", label: ROUTES.adminSpiele.title, saison: "adminSpiele", icon: "spielplan" },
      { id: "teams", label: ROUTES.adminTeams.title, saison: "adminTeams", icon: "teams" },
    ],
  },
];

/** The rail, the phone's bar and its sheet at this address, the sheet holding the two pages the bar leaves out. */
async function renderMenus(path: string, saisons: Saisons | null) {
  address.path = path;
  address.saison = saisons?.standard;
  await act(async () =>
    renderUnderNext(
      <Suspense fallback={null}>
        <SaisonScope value={{ saisons: Promise.resolve(saisons), home: "adminOverview", withoutSaison: ROUTES.adminSaisons.path(), pages: [] }}>
          <MenuScope value={{ groups: GROUPS, bar: ["overview", "saisons"], extra: [] }}>
            <RailEntries groups={GROUPS} />
            <BarPlaces />
          </MenuScope>
        </SaisonScope>
      </Suspense>,
      atAddress,
    ),
  );
}

/** Every link marked as the page the person is on, by its name. */
const lit = () => screen.getAllByRole("link", { current: "page" }).map((link) => link.textContent);

// The harm: where every season entry leads to one address, a rule lighting each entry it leads to lights several, or
// the wrong one, which no look at a menu outside that state shows.
describe("the entry marked as the current page", () => {
  it("is the one whose own address it is, in a league with no season, whose season pages all lead to that address", async () => {
    await renderMenus(ROUTES.adminSaisons.path(), null);

    expect(lit()).toEqual([ROUTES.adminSaisons.title, ROUTES.adminSaisons.title]);
    // „Mehr“'s sheet, holding the two season pages the bar leaves out, which lead to that address too.
    await userEvent.click(screen.getByRole("button", { name: COPY.template.more }));
    const sheet = await screen.findByRole("dialog", { name: COPY.template.more });
    expect(
      within(sheet)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href")]),
    ).toEqual([
      [ROUTES.adminSpiele.title, ROUTES.adminSaisons.path()],
      [ROUTES.adminTeams.title, ROUTES.adminSaisons.path()],
    ]);
    expect(within(sheet).queryAllByRole("link", { current: "page" })).toEqual([]);
  });

  it("is the one season page of a frame holding no season, at the address it leads to meanwhile", async () => {
    const page = ROUTES.schiedsrichterOverview;
    address.path = ROUTES.areaSchiedsrichter.path();
    address.saison = undefined;
    await act(async () =>
      renderUnderNext(
        <Suspense fallback={null}>
          <SaisonScope value={{ saisons: Promise.resolve(null), home: "schiedsrichterOverview", withoutSaison: address.path, pages: [] }}>
            <RailEntries groups={[{ entries: [{ id: "overview", label: page.title, saison: "schiedsrichterOverview", icon: "overview" }] }]} />
          </SaisonScope>
        </Suspense>,
        atAddress,
      ),
    );

    expect(lit()).toEqual([page.title]);
  });
});

// A match and the Spielsuche lie under the season's own address, so an entry for that address takes their mark and
// their season switch from the Spielplan, and every page still renders.
describe("a page of the Spielplan's, in a menu that also holds the season's own address", () => {
  const groups: RailGroup[] = [
    {
      entries: [
        { id: "overview", label: COPY.shared.overview, href: ROUTES.saison.path("2027"), icon: "overview" },
        { id: "spielplan", label: ROUTES.spielplan.title, saison: "spielplan", icon: "spielplan" },
      ],
    },
  ];

  it.each([ROUTES.spiel.path("2027", "s1"), ROUTES.spielSearch.path("2027")])(
    "marks the Spielplan in the rail and the bar at %s, with no way back in the band",
    async (path) => {
      address.path = path;
      address.saison = "2027";
      const saisons = Promise.resolve<Saisons>({ entries: [{ id: "2027", span: "" }], standard: "2027" });
      await act(async () =>
        renderUnderNext(
          <Suspense fallback={null}>
            <SaisonScope value={{ saisons, home: "spielplan", pages: [] }}>
              <MenuScope value={{ groups, bar: ["overview", "spielplan"], extra: [] }}>
                <BandStart start={null} />
                <RailEntries groups={groups} />
                <BarPlaces />
              </MenuScope>
            </SaisonScope>
          </Suspense>,
          atAddress,
        ),
      );

      expect(lit()).toEqual([ROUTES.spielplan.title, ROUTES.spielplan.title]);
      expect(screen.queryByRole("link", { name: COPY.shared.back })).toBeNull();
    },
  );

  it("switches from a match to the other season's Spielplan", () => {
    expect(
      counterpart({
        path: ROUTES.spiel.path("2027", "s1"),
        params: { saison: "2027", spiel: "s1" },
        to: "2026",
        home: ROUTES.saison.path,
        pages: [ROUTES.saison.path, ROUTES.spielplan.path],
      }),
    ).toBe(ROUTES.spielplan.path("2026"));
  });
});

/** Where each link of the rail, the bar and its sheet leads. */
const hrefs = () => screen.getAllByRole("link").map((link) => link.getAttribute("href"));

// A page whose address names no season, such as the Spielorte, keeps the season the person last chose: one that fell back
// to the standard would send their next press into another season's pages, which looks right on every page alone.
describe("the season a page whose address names none works in", () => {
  it("is the one the last address named, while the frame stays mounted", async () => {
    const saisons = Promise.resolve<Saisons>({
      entries: [
        { id: "2026", span: "" },
        { id: "2025", span: "" },
      ],
      standard: "2026",
    });
    const menus = () => (
      <Suspense fallback={null}>
        <SaisonScope value={{ saisons, home: "adminOverview", withoutSaison: ROUTES.adminSaisons.path(), pages: [] }}>
          <RailEntries groups={GROUPS} />
        </SaisonScope>
      </Suspense>
    );
    address.path = ROUTES.adminSpiele.path("2025");
    address.saison = "2025";
    const { rerender } = await act(async () => renderUnderNext(menus(), atAddress));

    address.path = ROUTES.adminSpielorte.path();
    address.saison = undefined;
    await act(async () => rerender(menus()));

    expect(hrefs()).toEqual([
      ROUTES.adminOverview.path("2025"),
      ROUTES.adminSaisons.path(),
      ROUTES.adminSpiele.path("2025"),
      ROUTES.adminTeams.path("2025"),
    ]);
  });

  // A role's root draws the standard season's Übersicht, so a frame keeping the season chosen before there names 2025
  // around a page showing 2026, and marks no entry for the page the person is on.
  it("is the standard at the role's root, whose Übersicht is the entry marked, whatever was chosen before", async () => {
    const saisons = Promise.resolve<Saisons>({
      entries: [
        { id: "2026", span: "" },
        { id: "2025", span: "" },
      ],
      standard: "2026",
    });
    const menus = () => (
      <Suspense fallback={null}>
        <SaisonScope value={{ saisons, home: "adminOverview", withoutSaison: ROUTES.adminSaisons.path(), pages: [] }}>
          <RailEntries groups={GROUPS} />
        </SaisonScope>
      </Suspense>
    );
    address.path = ROUTES.adminSpiele.path("2025");
    address.saison = "2025";
    const { rerender } = await act(async () => renderUnderNext(menus(), atAddress));

    address.path = ROUTES.admin.path();
    address.saison = undefined;
    await act(async () => rerender(menus()));

    expect(hrefs()).toEqual([
      ROUTES.adminOverview.path("2026"),
      ROUTES.adminSaisons.path(),
      ROUTES.adminSpiele.path("2026"),
      ROUTES.adminTeams.path("2026"),
    ]);
    expect(lit()).toEqual([ROUTES.adminOverview.title]);
  });

  // Back to such a page showing the season chosen since names one the page never showed, and its rail leads there, which
  // looks right on the page alone.
  it("is the one its history entry showed on Back, and the standard in a scope opened afresh", async () => {
    const saisons = Promise.resolve<Saisons>({
      entries: [
        { id: "2027", span: "" },
        { id: "2026", span: "" },
      ],
      standard: "2026",
    });
    const menus = () => (
      <Suspense fallback={null}>
        <SaisonScope value={{ saisons, home: "adminOverview", withoutSaison: ROUTES.adminSaisons.path(), pages: [] }}>
          <RailEntries groups={GROUPS} />
        </SaisonScope>
      </Suspense>
    );
    // The browser's entries, which jsdom has no Navigation API for: Next renders a pushed page before it writes the
    // entry, and a traversal moves the entry before Next renders the page.
    const navigation = Object.assign(new EventTarget(), { currentEntry: { key: "", url: "" } });
    vi.stubGlobal("navigation", navigation);
    const enter = (key: string, path: string) =>
      act(() => {
        navigation.currentEntry = { key, url: new URL(path, location.href).href };
        navigation.dispatchEvent(new Event("currententrychange"));
      });

    address.path = ROUTES.adminOverview.path("2027");
    address.saison = "2027";
    enter("overview", address.path);
    const { rerender, unmount } = await act(async () => renderUnderNext(menus(), atAddress));
    const show = async (path: string, saison?: string) => {
      address.path = path;
      address.saison = saison;
      await act(async () => rerender(menus()));
    };
    await show(ROUTES.adminSaisons.path());
    enter("saisons", ROUTES.adminSaisons.path());
    await show(ROUTES.adminSaison.path("2026"), "2026");
    enter("saison", ROUTES.adminSaison.path("2026"));

    enter("saisons", ROUTES.adminSaisons.path());
    await show(ROUTES.adminSaisons.path());

    expect(hrefs()).toEqual([
      ROUTES.adminOverview.path("2027"),
      ROUTES.adminSaisons.path(),
      ROUTES.adminSpiele.path("2027"),
      ROUTES.adminTeams.path("2027"),
    ]);

    unmount();
    await act(async () => renderUnderNext(menus(), atAddress));

    expect(hrefs()).toEqual([
      ROUTES.adminOverview.path("2026"),
      ROUTES.adminSaisons.path(),
      ROUTES.adminSpiele.path("2026"),
      ROUTES.adminTeams.path("2026"),
    ]);
  });
});

const TEAM_GROUPS: RailGroup[] = [
  {
    entries: [
      { id: "overview", label: ROUTES.teamOverview.title, team: "teamOverview", icon: "overview" },
      { id: "spiele", label: ROUTES.teamSpiele.title, team: "teamSpiele", icon: "spielplan" },
      { id: "kader", label: ROUTES.teamKader.title, team: "teamKader", icon: "teams" },
      { id: "registrierungen", label: ROUTES.teamRegistrierungen.title, team: "teamRegistrierungen", icon: "registrierungen" },
    ],
  },
];

/** A person holding the club Ahorn in two seasons and the club Weide in one. */
const TEAMS = [
  { team: "weide", entries: [{ id: "2027", span: "" }], standard: "2027" },
  {
    team: "ahorn",
    entries: [
      { id: "2027", span: "" },
      { id: "2026", span: "" },
    ],
    standard: "2027",
  },
];

/** That person's team rail at the Kader page of a team's season, by where each entry leads. */
async function teamRailAt(team: string, saison: string) {
  address.path = ROUTES.teamKader.path(team, saison);
  address.saison = saison;
  address.team = team;
  onTestFinished(() => {
    address.team = undefined;
  });
  await act(async () =>
    renderUnderNext(
      <Suspense fallback={null}>
        <SaisonScope value={{ teams: Promise.resolve(TEAMS), home: "teamOverview", pages: [] }}>
          <RailEntries groups={TEAM_GROUPS} />
        </SaisonScope>
      </Suspense>,
      atAddress,
    ),
  );
  return screen.getAllByRole("link").map((link) => link.getAttribute("href"));
}

// A team's route takes the team and then the season, a public club page's the season and then the team: an entry filled
// in the other way round, or with another team the person holds, is a link that still renders and leads somewhere else.
describe("a team frame's rail", () => {
  it("leads every entry to the team and the season its address names, and marks the page the person is on", async () => {
    expect(await teamRailAt("ahorn", "2026")).toEqual([
      "/area/team/ahorn/2026",
      "/area/team/ahorn/2026/spiele",
      "/area/team/ahorn/2026/kader",
      "/area/team/ahorn/2026/registrierungen",
    ]);
    expect(lit()).toEqual([ROUTES.teamKader.title]);
  });

  // Each of these pages answers with the refusal, so a menu led to a team the person does hold would show the
  // refusal's card under another team's pages.
  it("keeps the menu at the team and the season the address spells where the person does not hold that team", async () => {
    expect(await teamRailAt("linde", "2025")).toEqual([
      "/area/team/linde/2025",
      "/area/team/linde/2025/spiele",
      "/area/team/linde/2025/kader",
      "/area/team/linde/2025/registrierungen",
    ]);
    expect(lit()).toEqual([ROUTES.teamKader.title]);
  });
});

// A bar laid out by the places parsed so far moves every place sideways while the document arrives, in a browser that
// paints a document as it parses it; the one the layout checks run in holds the paint until the page is parsed.
describe("the phone bar's tracks", () => {
  it("are stated as the server sends the bar, one for each place it draws, the account's among them", async () => {
    const page = await drawnOnServer(
      underNext(
        <SaisonScope value={{ saisons: Promise.resolve(null), home: "adminOverview", withoutSaison: ROUTES.adminSaisons.path(), pages: [] }}>
          <MenuScope
            value={{
              groups: GROUPS,
              bar: ["overview", "saisons"],
              extra: [],
              account: Promise.resolve({ address: { record: "verwaltung@example.com" } }),
            }}>
            <BarPlaces />
          </MenuScope>
        </SaisonScope>,
        { pathname: ROUTES.adminSaisons.path(), params: {} },
      ),
    );

    const bar = page.querySelector("nav");
    // The two places, „Mehr“ for the two entries the bar leaves out, and the account.
    expect([bar?.style.gridTemplateColumns, bar?.children.length]).toStrictEqual(["repeat(4, minmax(0px, 1fr))", 4]);
  });
});
