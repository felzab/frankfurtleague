import { expect } from "@playwright/test";

import { scrollsSideways } from "../support/controls";
import { test } from "../support/journey";
import { FINISHED, RUNNING } from "../support/madeUpLeague";

/** Each public page of the seed's running season, and the title it is read by once drawn. */
const PAGES = [
  ["/", "Die Fußballliga der Frankfurter Abi-\u2060Jahrgänge"],
  [`/saisons/${RUNNING}`, "Übersicht"],
  [`/saisons/${RUNNING}/spielplan`, "Spielplan"],
  [`/saisons/${RUNNING}/tabelle`, "Tabelle"],
  [`/saisons/${RUNNING}/ko-runde`, "K.-o.-Runde"],
  [`/saisons/${RUNNING}/teams`, "Teams"],
  [`/saisons/${RUNNING}/torschuetzen`, "Torschützen"],
] as const;

test("no public page scrolls sideways at a phone's width", async ({ page }) => {
  const profile = page.viewportSize();
  if (profile === null) throw new Error("the phone project's profile sets a viewport");

  for (const width of [profile.width, 360]) {
    await page.setViewportSize({ ...profile, width });
    for (const [address, title] of PAGES) {
      await page.goto(address);
      await expect(page.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();

      expect(await scrollsSideways(page), `${address} scrolls sideways at ${String(width)} px`).toBe(false);
    }
  }
});

test("a finished season's overview scrolls to its open last stage", async ({ page }) => {
  await page.goto(`/saisons/${FINISHED}`);

  // The card's last line, which its links draw below a phone's window while the page stands at its top.
  await expect(page.getByRole("main").getByRole("link", { name: "Tabelle", exact: true })).toBeInViewport({ ratio: 1 });
});
