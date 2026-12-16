// @vitest-environment jsdom
import { useState } from "react";

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";

import { ComboBox } from "./ComboBox";
import { HeldForm } from "./HeldForm";

const SPIELORT = COPY.spielplan.fact.spielort;
const CREATE = COPY.shared.withObject(SPIELORT, "create");

/** A venue field as the match editor holds it: its value held by the page, its text by the field. */
function SpielortField({ onCreate, onChange }: { onCreate: (typed: string) => void; onChange: (id: string | null) => void }) {
  const [value, setValue] = useState<string | null>("ost");
  return (
    <ComboBox
      label={SPIELORT}
      options={[
        { id: "ost", label: { record: "Sportplatz Ost" } },
        { id: "west", label: { record: "Sportplatz West" } },
        { id: "halle", label: { record: "Sporthalle Nord" } },
      ]}
      value={value}
      onChange={(id) => {
        setValue(id);
        onChange(id);
      }}
      create={{ label: CREATE, onCreate }}
    />
  );
}

describe("a combo box's create entry", () => {
  // The harm: a create press changing the field's value, which the next save of any other field carries along unasked.
  // A press into the box, or on the arrow after a choice, that left the old name standing would join it to the new one.
  it("hands on the text typed after a choice and a press on the arrow, alone, and leaves the value as it was", async () => {
    const onCreate = vi.fn();
    const onChange = vi.fn();
    render(
      <SpielortField
        onCreate={onCreate}
        onChange={onChange}
      />,
    );
    await userEvent.click(screen.getByRole("combobox"));
    await userEvent.keyboard("West");
    await userEvent.click(screen.getByRole("option", { name: "Sportplatz West" }));
    await userEvent.click(screen.getByRole("button"));
    await userEvent.keyboard("Sportpark Süd");
    await userEvent.click(screen.getByRole("option", { name: CREATE }));
    expect(onCreate).toHaveBeenCalledWith("Sportpark Süd");
    expect(onChange).toHaveBeenCalledExactlyOnceWith("west");
  });
});

describe("a combo box's search", () => {
  // The harm: a pupil who leaves out a hyphen finds no school and enters a known one as new, which makes a second club.
  it("finds a name with a hyphen by its words typed with a space", async () => {
    render(
      <ComboBox
        label={SPIELORT}
        options={[
          { id: "goethe", label: { record: "Goethe-Brion Höchst-Unterliederbach" } },
          { id: "ost", label: { record: "Sportplatz Ost" } },
        ]}
        plural={COPY.page.adminSpielorte}
      />,
    );
    await userEvent.type(screen.getByRole("combobox"), "goethe brion");
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(["Goethe-Brion Höchst-Unterliederbach"]);
  });
});

describe("a required combo box a press left marked", () => {
  // The harm: a referee correcting a goal sees the chosen player marked as missing, and the next press misses its button.
  it("keeps its mark while a name is typed, and loses it once a record is chosen, the box still focused", async () => {
    const { container } = render(
      <HeldForm
        fieldErrors={undefined}
        rules={{ spielort: { required: true } }}
        isBusy={false}
        onSend={() => undefined}>
        <ComboBox
          label={SPIELORT}
          name="spielort"
          options={[{ id: "ost", label: { record: "Sportplatz Ost" } }]}
          plural={COPY.page.adminSpielorte}
        />
        <button type="submit">{COPY.shared.verb.save}</button>
      </HeldForm>,
    );
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.save }));
    const input = screen.getByRole("combobox");
    await userEvent.type(input, "Ost");
    expect(container.textContent).toContain(COPY.shared.field.required);

    await userEvent.click(screen.getByRole("option", { name: "Sportplatz Ost" }));
    expect(document.activeElement).toBe(input);
    expect(container.textContent).not.toContain(COPY.shared.field.required);
  });
});
