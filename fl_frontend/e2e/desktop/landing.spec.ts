import { expect } from "@playwright/test";

import { enteredDialog } from "../support/controls";
import { hydrated, test } from "../support/journey";
import { RUNNING } from "../support/madeUpLeague";

/** The landing's one heading, its tagline. */
const TAGLINE = "Die Fußballliga der Frankfurter Abi-\u2060Jahrgänge";

/** A match's page of the running season, as the landing's card and the Spielplan link it, by its whole pathname. */
const SPIEL_PATH = new RegExp(`^/saisons/${RUNNING}/spiele/[0-9a-f]{24}$`);

test("the landing's first act leads to the season's Spielplan, and a landing match opens as the pop-up", async ({ page }) => {
  let ready = hydrated(page);
  await page.goto("/");
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: TAGLINE })).toBeVisible();
  await ready;

  await page.getByRole("main").getByRole("link", { name: "Zum Spielplan", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === `/saisons/${RUNNING}/spielplan`);
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Spielplan" })).toBeVisible();

  await page.goto(`/saisons/${RUNNING}`);
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Übersicht" })).toBeVisible();
  // The season's line marks the matchday the seed plays today.
  await expect(page.getByRole("main").locator("li[aria-current='step']")).toContainText("2. Spieltag");

  ready = hydrated(page);
  await page.goto("/");
  await ready;

  // A match row of the season card opens the match as the pop-up over the landing, through the root slot.
  const row = page.getByRole("main").locator(`a[href^='/saisons/${RUNNING}/spiele/']`).first();
  await row.click();
  await expect(page).toHaveURL((url) => SPIEL_PATH.test(url.pathname));
  const popup = await enteredDialog(page);
  // The landing stays beneath it, drawn: the open pop-up hides it from the accessibility tree alone, where a landing
  // Next keeps after leaving it is not drawn at all.
  await expect(
    page.getByRole("main", { includeHidden: true }).getByRole("heading", { level: 1, name: TAGLINE, includeHidden: true }),
  ).toBeVisible();

  // Back closes the pop-up and leaves the landing.
  await page.goBack();
  await expect(popup).toBeHidden();
  await expect(page).toHaveURL((url) => url.pathname === "/");
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: TAGLINE })).toBeVisible();
});

test("the rail's six season pages and the sponsors page each stand under their own heading", async ({ page }) => {
  // `/saisons`, the address a link uses where it cannot know the season, sends the browser on to the season the site
  // is on in-stream.
  await page.goto("/saisons");
  await expect(page).toHaveURL((url) => url.pathname === `/saisons/${RUNNING}`);
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Übersicht" })).toBeVisible();

  // The rail's entries in its order, each a link to the season's page of that name.
  for (const [label, address] of [
    ["Spielplan", `/saisons/${RUNNING}/spielplan`],
    ["K.-o.-Runde", `/saisons/${RUNNING}/ko-runde`],
    ["Tabelle", `/saisons/${RUNNING}/tabelle`],
    ["Teams", `/saisons/${RUNNING}/teams`],
    ["Torschützen", `/saisons/${RUNNING}/torschuetzen`],
    ["Übersicht", `/saisons/${RUNNING}`],
  ] as const) {
    await page.getByRole("navigation", { name: "Hauptmenü" }).getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL((url) => url.pathname === address);
    await expect(page.getByRole("main").getByRole("heading", { level: 1, name: label })).toBeVisible();
  }

  // The sponsors page, reached from the classic footer's „Liga“ group.
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Sponsoren", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/sponsors");
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Sponsoren" })).toBeVisible();
});
