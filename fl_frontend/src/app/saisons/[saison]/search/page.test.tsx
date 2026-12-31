// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it, onTestFinished } from "vitest";

import { ROUTES } from "@/core/routes";
import { ListQueryScope } from "@/kit/ListTable";
import { serveBackend } from "@/test-support/backend";
import { renderUnderNext } from "@/test-support/nextContexts";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { FRAME_2027, side, SPIEL } from "@/test-support/spielFixtures";

import type { FLSpielJoined, FLSpielplanResponse } from "@/core/generated/client/types";
import type { ListPage } from "@/kit/ListPage";
import type { ComponentProps, ReactElement } from "react";

const GOETHE = side("a".repeat(24), "Goethe");
const HELMHOLTZ = side("b".repeat(24), "Helmholtz");
const LESSING = side("c".repeat(24), "Lessing");
const KLEIST = side("d".repeat(24), "Kleist");

const spiel = (
  nr: number,
  spieltag: string,
  phase: FLSpielJoined["saison_phase"],
  team1: typeof GOETHE,
  team2: typeof GOETHE,
): FLSpielJoined => ({
  ...SPIEL,
  id: String(nr).repeat(24),
  saison_phase: phase,
  spiel_nr: nr,
  spieltag_id: spieltag,
  team1,
  team2,
});

/** The final's matches are served by fixture number, against the order of their kick-offs. */
const SPIELPLAN = {
  current_spieltag_id: null,
  spieltage: [
    {
      id: "g1",
      saison_phase: "gruppenphase",
      position: 1,
      spiele: [{ ...spiel(1, "g1", "gruppenphase", GOETHE, HELMHOLTZ), date: "2027-02-11" }],
    },
    { id: "g2", saison_phase: "gruppenphase", position: 2, spiele: [spiel(2, "g2", "gruppenphase", LESSING, HELMHOLTZ)] },
    {
      id: "f1",
      saison_phase: "finale",
      position: 1,
      spiele: [
        spiel(3, "f1", "finale", HELMHOLTZ, GOETHE),
        { ...spiel(4, "f1", "finale", LESSING, KLEIST), date: "2027-06-01", time: "10:00" },
      ],
    },
  ].map((spieltag) => ({ ...spieltag, saison_id: "2027", start: null, end: null, version: 1 })),
} as FLSpielplanResponse;

const ANSWERS: Readonly<Record<string, unknown>> = { "/saisons/frame": FRAME_2027, "/saisons/2027/spielplan": SPIELPLAN };

serveBackend(({ method, path }) => (method === "GET" ? ANSWERS[path] : undefined));
doubleNextRequest();

const { default: SpielSearchPage } = await import("./page");

async function found(typed: string) {
  const page = (await SpielSearchPage({ params: Promise.resolve({ saison: "2027" }), searchParams: Promise.resolve({}) })) as ReactElement<
    ComponentProps<typeof ListPage>
  >;
  const { unmount } = renderUnderNext(<ListQueryScope initial={typed}>{page.props.children}</ListQueryScope>);
  onTestFinished(unmount);
  return screen.getAllByRole("link").map((card) => card.getAttribute("href"));
}

const pageOf = (nr: number) => ROUTES.spiel.path("2027", String(nr).repeat(24));

// Words that miss a match's phase, matchday or club hide it from a visitor typing them, with nothing failing.
describe("the Spielsuche's words", () => {
  it.each([
    ["the phase", "Gruppenphase", [pageOf(1), pageOf(2)]],
    ["a club standing on either side", GOETHE.name, [pageOf(1), pageOf(3)]],
    ["its number, neither the year, the month nor the hour answering for one", "Spiel 2", [pageOf(2)]],
    ["its day and its month as a word", "1. Juni", [pageOf(4)]],
    ["its date without the zeros", "1.6.", [pageOf(4)]],
    ["its date with a space", "1. 6.", [pageOf(4)]],
    ["the matchday's name as the Spielplan's tab names it", "2. Spieltag", [pageOf(2)]],
  ])("find a match by %s", async (_by, typed, pages) => {
    expect(await found(typed)).toStrictEqual(pages);
  });
});

// The harm: a matchday played over two days lists a Sunday match above a Saturday one, which only a split matchday
// whose fixture numbers run against its kick-offs shows, and the made-up league holds none.
describe("the Spielsuche's list", () => {
  it("runs each matchday's matches by kick-off, not in the order they are served", async () => {
    expect(await found("")).toStrictEqual([pageOf(1), pageOf(2), pageOf(4), pageOf(3)]);
  });
});
