// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";

import { BewerbungFields } from "./BewerbungFields";

describe("the school box's last entry", () => {
  // The harm: the entry disables the box holding the focus, which leaves a keyboard user on the document.
  it("hands the focus to the new school's team name, which holds what was typed", async () => {
    render(
      <BewerbungFields
        schulen={[{ id: "65a1f0c2e4b0a1b2c3d4e5f6", name: "Goethe-Gymnasium" }]}
        taken={[]}
      />,
    );
    await userEvent.type(screen.getByRole("combobox", { name: COPY.shared.facts.school }), "Lessing");
    await userEvent.keyboard("{ArrowDown}{Enter}");

    const teamName = screen.getByRole("textbox", { name: COPY.team.teamName });
    expect(document.activeElement).toBe(teamName);
    expect(teamName).toHaveProperty("value", "Lessing");
  });
});
