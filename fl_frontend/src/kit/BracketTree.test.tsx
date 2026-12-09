// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";

import { BracketTree } from "./BracketTree";

import type { BracketRound, BracketSpiel } from "./BracketTree";

const { phase } = COPY.shared;
const ROUND_NAMES = [phase.achtelfinale, phase.viertelfinale, phase.halbfinale, phase.finale];

const spiel = (id: string): BracketSpiel => ({
  id,
  nummer: 1,
  href: `/saisons/2027/spiele/${id}`,
  when: COPY.spielplan.when(null, null),
  team1: { name: { record: `Heim ${id}` }, plaque: { quelle: COPY.spielplan.quelle.gruppeShort("A", 1) } },
  team2: { name: { record: `Gast ${id}` }, plaque: { quelle: COPY.spielplan.quelle.gruppeShort("B", 2) } },
});

/** The last `count` rounds of the bracket, each half as wide as the one before, the Finale last. */
function bracket(count: number): readonly [BracketRound, ...BracketRound[]] {
  const names = ROUND_NAMES.slice(-count);
  const rounds = names.map((label, index) => ({
    id: label,
    label,
    spiele: Array.from({ length: 2 ** (names.length - 1 - index) }, (_, slot) => spiel(`${label}-${String(slot)}`)),
  }));
  const [first, ...rest] = rounds;
  if (first === undefined) throw new Error("a bracket has a Finale");
  return [first, ...rest];
}

/**
 * Each round as the page reads it, top to bottom: its heading's words, with the count of cards in the one list that
 * bears that name and no other.
 */
function rowsOf() {
  const lists = screen.getAllByRole("list");
  const rows = screen.getAllByRole("heading", { level: 2 }).map((heading) => {
    const name = heading.textContent;
    return [name, within(screen.getByRole("list", { name })).getAllByRole("link").length];
  });
  // Every list is one round's, named by its heading.
  expect(rows).toHaveLength(lists.length);
  return rows;
}

describe("the K.-o.-Baum", () => {
  it.each([
    [1, [["Finale", 1]]],
    [
      2,
      [
        ["Halbfinale", 2],
        ["Finale", 1],
      ],
    ],
    [
      3,
      [
        ["Viertelfinale", 4],
        ["Halbfinale", 2],
        ["Finale", 1],
      ],
    ],
    [
      4,
      [
        ["Achtelfinale", 8],
        ["Viertelfinale", 4],
        ["Halbfinale", 2],
        ["Finale", 1],
      ],
    ],
  ])("draws %i rounds upright, the first on top and the Finale at the bottom", (count, rows) => {
    render(<BracketTree rounds={bracket(count)} />);

    expect(screen.getByRole("region", { name: COPY.shared.kOBaum })).toBeTruthy();
    expect(rowsOf()).toStrictEqual(rows);
  });

  // The harm: a round of 16 squeezed into a phone's width, its eight cards printing names and figures over each other.
  // jsdom lays nothing out, so the case reads the classes that hold the width: the round at least eight cards wide, so
  // the tree scrolls sideways, and each card the narrow card's width.
  it("keeps an eight-match round's cards at their width, the tree scrolling sideways", () => {
    render(<BracketTree rounds={bracket(4)} />);

    const round = screen.getByRole("list", { name: phase.achtelfinale });
    expect(round.parentElement?.classList.contains("min-w-[calc(8*var(--bracket-column))]")).toBe(true);
    const cards = within(round)
      .getAllByRole("listitem")
      .map((item) => item.firstElementChild?.classList.contains("w-bracket-narrow"));
    expect(cards).toStrictEqual(Array.from({ length: 8 }, () => true));
  });

  // The harm: a final won on penalties reading on a phone as a win in play, since its figures add the shoot-out's goals.
  it("shows „n. E.“ on the narrow card after a shoot-out, not only to a screen reader", () => {
    const finale = { ...spiel("finale"), result: { tore: { team1: 2, team2: 2 }, elfmeterschiessen: { team1: 2, team2: 4 } } };
    render(<BracketTree rounds={[{ id: "finale", label: phase.finale, spiele: [finale] }]} />);

    // The mark stands as a text node beside the number, so each match is the element holding it.
    const marks = screen.getAllByText((_, element) =>
      [...(element?.childNodes ?? [])].some(
        (node) => node.nodeType === Node.TEXT_NODE && node.textContent === COPY.shared.afterElfmeterschiessen,
      ),
    );
    const hidden = marks.map((mark) => mark.closest('[class~="@max-2xl:sr-only"]') !== null);
    expect(hidden).toStrictEqual([false]);
  });
});
