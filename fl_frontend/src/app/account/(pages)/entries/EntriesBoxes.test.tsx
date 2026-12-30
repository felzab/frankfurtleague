// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { SPIELER_TEXT_VERSION } from "@/core/einwilligungWordings";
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

/* The harm: a consent withdrawn on another device stays ticked through a refresh, so the next save of any box gives it back. */
it("follows what is stored, and keeps a box moved and not yet saved", async () => {
  const { rerender } = renderUnderNext(boxes(GIVEN));
  const [name, media] = screen.getAllByRole<HTMLInputElement>("checkbox");
  expect([name?.checked, media?.checked]).toStrictEqual([true, false]);
  await userEvent.click(media as HTMLElement);

  rerender(boxes({ ...GIVEN, website_name: false }));

  expect([name?.checked, media?.checked]).toStrictEqual([false, true]);
});
