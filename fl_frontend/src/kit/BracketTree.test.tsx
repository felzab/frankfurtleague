// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";

import { BracketTree } from "./BracketTree";

import type { Copy } from "@/core/copy";
import type { BracketRound, BracketSpiel } from "./BracketTree";

const { phase } = COPY.shared;

const spiel = (id: string): BracketSpiel => ({
  id,
  spielNr: 1,
  href: `/saisons/2027/spiele/${id}`,
  when: COPY.spielplan.when(null, null),
  team1: { name: { record: `Heim ${id}` }, plaque: { quelle: COPY.spielplan.quelle.gruppeShort("A", 1) } },
  team2: { name: { record: `Gast ${id}` }, plaque: { quelle: COPY.spielplan.quelle.gruppeShort("B", 2) } },
});

/** A round of `count` matches under its name. */
const round = (label: Copy, count: number): BracketRound => ({
  id: label,
  label,
  spiele: Array.from({ length: count }, (_, slot) => spiel(`${label}-${String(slot)}`)),
});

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
  it("draws its rounds upright, the first on top and the Finale at the bottom", () => {
    render(
      <BracketTree
        rounds={[round(phase.achtelfinale, 8), round(phase.viertelfinale, 4), round(phase.halbfinale, 2), round(phase.finale, 1)]}
      />,
    );

    expect(screen.getByRole("region", { name: COPY.shared.kOBaum })).toBeTruthy();
    expect(rowsOf()).toStrictEqual([
      ["Achtelfinale", 8],
      ["Viertelfinale", 4],
      ["Halbfinale", 2],
      ["Finale", 1],
    ]);
  });
});
