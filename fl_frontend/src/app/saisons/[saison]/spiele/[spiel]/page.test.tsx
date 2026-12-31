// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { assert, describe, expect, it, onTestFinished } from "vitest";

import { COPY } from "@/core/copy/shared";
import { SERVER_COPY } from "@/core/serverCopy";
import { SpielEvents } from "@/kit/SpielEvents";
import { NOT_FOUND_METADATA } from "@/shared/utils/notFoundMetadata";
import { serveBackend } from "@/test-support/backend";
import { renderUnderNext } from "@/test-support/nextContexts";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { FRAME_2027, side, SPIEL } from "@/test-support/spielFixtures";

import type { FLSpielPageResponse } from "@/core/generated/client/types";
import type { ReadRecord } from "@/kit/ReadPage";
import type { ReactElement } from "react";

const FORFEIT: FLSpielPageResponse = {
  spiel: {
    ...SPIEL,
    ergebnis: "3:0",
    sonderereignis: "nichtantreten_team2",
    team1: side("64b000000000000000000003", "Birke", { tore: 3 }),
    team2: side("64b000000000000000000004", "Weide", { tore: 0 }),
  },
  spieltag_position: 1,
  count_spieltage_in_phase: 3,
  standings: { team1: null, team2: null },
  aufstellungen: { team1: null, team2: null },
  bericht: { scorers: [], cards: [{ colour: "gelb", minute: "12", side: "team1", spieler: { first_name: "Mia", last_name: "Krause" } }] },
  photo_ids: [],
};

const backend = serveBackend(({ method, path }) => (method === "GET" && path === "/saisons/frame" ? FRAME_2027 : undefined));
doubleNextRequest();

const { default: SpielPage, generateMetadata } = await import("./page");

/** The page's record over the match the backend serves it. */
async function recordOf(served: FLSpielPageResponse): Promise<ReadRecord> {
  backend.answerWith(({ method, path }) => {
    if (method !== "GET") return undefined;
    if (path === "/saisons/frame") return FRAME_2027;
    return path === `/saisons/2027/spiele/${SPIEL.id}` ? served : undefined;
  });

  const page = (await SpielPage({
    params: Promise.resolve({ saison: "2027", spiel: SPIEL.id }),
    searchParams: Promise.resolve({}),
  })) as ReactElement<ReadRecord>;
  return page.props;
}

describe("the match page's server render", () => {
  // The backend answers a malformed id as a route it does not know, which the read takes for a failure: the page
  // would show the error page, and every such address would key a cache entry of its own.
  it("answers a malformed match id as not-found before any read", async () => {
    const metadata = generateMetadata({ params: Promise.resolve({ saison: "2027", spiel: "not-an-id" }), searchParams: Promise.resolve({}) });

    // Titled as not found rather than thrown: a throw from the metadata leaves the tab the layout's title.
    await expect(metadata).resolves.toBe(NOT_FOUND_METADATA);
    expect(backend.sent.filter(({ path }) => path.includes("/spiele/"))).toStrictEqual([]);
  });

  // The harm: a card the referee reported on a forfeit, adopted and served, missing from the public page.
  it("draws a forfeit's adopted cards", async () => {
    const { groups } = await recordOf(FORFEIT);

    const events = groups.find((group) => group.kind === "events");
    expect(events?.title).toBe(SERVER_COPY.saison.spiel.toreAndCards);
    expect(events?.kind === "events" ? events.items : []).toMatchObject([{ side: "team1", colour: "gelb" }]);
  });

  // The harm: a goal credited to the wrong club, which an ordinary match's page never shows.
  it("stands an own goal under the side it counts for, the score moved for that side", async () => {
    const played: FLSpielPageResponse = {
      ...FORFEIT,
      spiel: { ...FORFEIT.spiel, sonderereignis: null },
      bericht: {
        scorers: [
          { minute: "45+1", side: "team2", eigentor: true, spieler: { first_name: "Jan", last_name: "O." } },
          { minute: "23", side: "team2", eigentor: false, spieler: { first_name: "Emma", last_name: "S." } },
        ],
        cards: [],
      },
    };
    const { groups } = await recordOf(played);
    const events = groups.find((group) => group.kind === "events");
    assert(events?.kind === "events");
    expect(events.items).toMatchObject([
      { side: "team2", score: { team1: 0, team2: 1 } },
      { side: "team1", score: { team1: 1, team2: 1 } },
    ]);

    const { unmount } = renderUnderNext(<SpielEvents {...events} />);
    onTestFinished(unmount);
    const list = within(screen.getByRole("list", { name: SERVER_COPY.saison.spiel.toreAndCards }));
    expect(list.getAllByRole("listitem")).toHaveLength(2);
    list.getByText("23. Minute, Tor, Emma S., Weide, 0:1");
    list.getByText("45. Minute plus 1, Eigentor, Jan O., Weide, 1:1");
  });

  // The harm: a loss the league declared, whose report is never adopted, reading „Noch keine offiziellen Tore und
  // Karten.“ for the rest of the season, as if goals were still to come.
  it("draws no goals and cards for a declared loss that holds none, its line-ups still drawn", async () => {
    const awarded: FLSpielPageResponse = {
      ...FORFEIT,
      spiel: { ...FORFEIT.spiel, sonderereignis: "spielverlust_team2" },
      bericht: { scorers: null, cards: null },
    };
    const { groups } = await recordOf(awarded);

    expect(groups.map(({ kind }) => kind)).toStrictEqual(["tiles", "folds"]);
  });

  // The harm: „Noch keine Aufstellung“ on a match whose clubs have both saved theirs, which the public may not read yet.
  it("draws no line-ups before they are public", async () => {
    const { groups } = await recordOf({
      ...FORFEIT,
      spiel: { ...FORFEIT.spiel, ergebnis: null, sonderereignis: null },
      aufstellungen: null,
      bericht: null,
    });

    expect(groups.map(({ kind }) => kind)).toStrictEqual(["tiles", "events"]);
  });

  // The harm: „Noch keine“ under a result entered by hand, or left by a report set aside, promising goals that may never come.
  it("says of a match without an adopted report that its goals are still to come before its result alone", async () => {
    const kindOf = async (spiel: Partial<FLSpielPageResponse["spiel"]>) => {
      const unadopted: FLSpielPageResponse = {
        ...FORFEIT,
        spiel: { ...FORFEIT.spiel, sonderereignis: null, ...spiel },
        bericht: { scorers: null, cards: null },
      };
      const { groups } = await recordOf(unadopted);
      const events = groups.find((group) => group.kind === "events");
      assert(events?.kind === "events");
      return events.empty;
    };
    const plural = SERVER_COPY.saison.spiel.officialToreAndCards;

    expect(await kindOf({ ergebnis: "0:0" })).toStrictEqual({ kind: "unrecorded", plural });
    expect(await kindOf({ ergebnis: null })).toStrictEqual({ kind: "none", plural });
  });

  // The harm: a photo on the line-up nobody can open or report, which looks the same as one that can.
  it("opens a line-up mark's photo in the viewer, and a mark without one takes no press", async () => {
    const played: FLSpielPageResponse = {
      ...FORFEIT,
      spiel: { ...FORFEIT.spiel, sonderereignis: null },
      aufstellungen: {
        team1: {
          formation: "ohne",
          spieler: [
            { first_name: "Lea", last_name: "B.", nummer: "7", rolle: null, photo_id: "64b000000000000000000005", starts: true, slot: null },
            { first_name: "Tom", last_name: "K.", nummer: "9", rolle: null, photo_id: null, starts: true, slot: null },
          ],
        },
        team2: null,
      },
    };
    const { groups } = await recordOf(played);
    const folds = groups.find((group) => group.kind === "folds");
    const { unmount } = renderUnderNext(folds?.kind === "folds" ? folds.folds : null);
    onTestFinished(unmount);

    // Folded, the card's body stands in the document hidden until found; its one other button is the fold's own head.
    const photos = screen.getAllByRole("button", { hidden: true }).flatMap((button) => button.getAttribute("aria-label") ?? []);
    expect(photos).toStrictEqual([COPY.shared.photoOf({ record: "Lea B." })]);
  });
});
