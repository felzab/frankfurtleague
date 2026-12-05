// @vitest-environment jsdom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Icon } from "./Icon";

describe("a glyph's size", () => {
  // A glyph sized by Lucide's `size` prop carries fixed pixels and stays small beside its words at 200 % text, which no
  // check sees.
  it("is set as its rem class, never as fixed pixels", () => {
    const { container } = render(
      <Icon
        glyph="check"
        size={16}
      />,
    );
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.classList.contains("size-4"), "the 16-px glyph lost its rem class").toBe(true);
    expect(svg?.getAttribute("width")).not.toBe("16");
  });
});
