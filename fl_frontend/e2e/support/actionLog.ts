import { expect } from "@playwright/test";

import { choose } from "./controls";

import type { Locator, Page } from "@playwright/test";

/**
 * Chooses `who` on the „Wer“ select in `scope`, never through the address, whose option values are opaque and read the
 * whole list where the log holds none.
 */
export async function chooseWho(page: Page, scope: Locator, who: string): Promise<void> {
  await choose(page, scope, /Wer$/, who);
  // The select shows what the page read from its address, so the list asserted after it is the chosen one's.
  await expect(scope.getByRole("button", { name: `${who} Wer` })).toBeVisible();
}
