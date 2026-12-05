// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";

import { CappedRows } from "./CappedRows";

/** A card's body of `count` rows, each opening its record by its link, as a card of open work holds them. */
const body = (count: number) => (
  <div>
    <CappedRows
      rows={Array.from({ length: count }, (_, index) => (
        <div key={index}>
          <a href={`/spiel/${String(index + 1)}`}>{`Spiel ${String(index + 1)}`}</a>
        </div>
      ))}
    />
  </div>
);

describe("a card's capped rows", () => {
  // The harm: rows stay hidden after the press, or a card at its cap ends in a button that shows nothing.
  it("show the rest in place on „Alle anzeigen“", async () => {
    const atCap = render(body(5));
    expect(screen.getAllByRole("link")).toHaveLength(5);
    expect(screen.queryByRole("button")).toBeNull();
    atCap.unmount();

    render(body(15));
    expect(screen.getAllByRole("link")).toHaveLength(5);

    await userEvent.click(screen.getByRole("button", { name: COPY.template.showAll }));

    expect(screen.getAllByRole("link")).toHaveLength(15);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
