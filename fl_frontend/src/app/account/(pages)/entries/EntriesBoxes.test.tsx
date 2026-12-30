// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { EINWILLIGUNG_WORDINGS, SPIELER_TEXT_VERSION } from "@/core/einwilligungWordings";
import { renderUnderNext } from "@/test-support/nextContexts";

import { EntriesBoxes } from "./EntriesBoxes";

import type { FLPersonChoices } from "@/core/generated/client/types";

vi.mock("./saveEinwilligung", () => ({ saveEinwilligung: vi.fn() }));
vi.mock("./photoActs", () => ({ removePhoto: vi.fn(), uploadPhoto: vi.fn() }));

const GIVEN: FLPersonChoices = { website_name: true, website_media: false, instagram_name: false, instagram_media: false };

const boxes = (einwilligung: FLPersonChoices) => (
  <EntriesBoxes
    holder="lena@example.org"
    entries={[
      {
        id: "spieler",
        title: { record: "Lena" },
        description: COPY.shared.saison,
        facts: [],
        carry: { kind: "spieler" },
        textVersion: SPIELER_TEXT_VERSION,
        einwilligung,
        givable: true,
      },
    ]}
  />
);

const NAME = EINWILLIGUNG_WORDINGS[SPIELER_TEXT_VERSION].groups[0].boxes[0].label;

// The website's box stands ahead of Instagram's, whose label is the same.
const nameBox = () => screen.getAllByRole<HTMLInputElement>("checkbox", { name: NAME })[0];

/* The harm: a consent withdrawn on another device stays ticked through a refresh, so the next save of any box gives it back. */
it("draws a box anew once what is stored has changed", () => {
  const { rerender } = renderUnderNext(boxes(GIVEN));
  expect(nameBox()?.checked).toBe(true);

  rerender(boxes({ ...GIVEN, website_name: false }));

  expect(nameBox()?.checked).toBe(false);
});
