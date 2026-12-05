import { expect } from "@playwright/test";

import { choose, enteredDialog, save, saveBar, typeInto } from "../support/controls";
import { ADMINISTRATOR_STATE, test } from "../support/journey";
import { PEOPLE, PLANNED, RUNNING } from "../support/madeUpLeague";

test.use({ storageState: ADMINISTRATOR_STATE });

/** The club this journey enters into the planned season. */
const ENTERED = PEOPLE.projects.desktop.entered.team;

/**
 * The kit colour the club's editor saves, one the seeded planned season holds for no club nor any application wishes,
 * since a season's colour is one team's.
 */
const COLOUR = "Grau";

/** The pupil this journey edits in the running season's squads. */
const KADER_PUPIL = PEOPLE.projects.desktop.kaderPupil;

test("a known club enters the planned season, and its editor's one save reaches both its records", async ({ page }) => {
  const website = `https://${ENTERED.toLowerCase()}.example.com/`;

  await page.goto(`/admin/saisons/${PLANNED}/teams`);
  await page.getByRole("button", { name: "Team eintragen" }).click();
  const dialog = await enteredDialog(page, "Team eintragen");
  await choose(page, dialog, /^Team$/, ENTERED);
  await choose(page, dialog, /^Gruppe/, /^Gruppe C/);
  await dialog.getByRole("button", { name: "Eintragen" }).click();
  await expect(dialog).toBeHidden();

  // The club's own field and its season row's, in one press of the bar.
  await page.getByRole("main").getByRole("link", { name: ENTERED }).click();
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: ENTERED })).toBeVisible();
  const main = page.getByRole("main");
  await typeInto(main.getByRole("textbox", { name: /^Website/ }), website);
  await choose(page, main, /Trikotfarbe/, COLOUR);
  await expect(saveBar(page).getByText("2 Änderungen", { exact: true })).toBeVisible();
  await save(page);

  // Read back from the server: both halves stand.
  await page.reload();
  await expect(main.getByRole("textbox", { name: /^Website/ })).toHaveValue(website);
  await expect(main.getByRole("button", { name: /Trikotfarbe/ })).toContainText(COLOUR);
});

test("a pupil's squad row saves from its editor", async ({ page }) => {
  await page.goto(`/admin/saisons/${RUNNING}/spieler`);
  await page.getByRole("main").getByRole("link", { name: KADER_PUPIL }).click();
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: KADER_PUPIL })).toBeVisible();

  const number = page.getByRole("main").getByRole("textbox", { name: /^Nummer/ });
  await typeInto(number, "23");
  await save(page);

  // Read back from the server.
  await page.reload();
  await expect(number).toHaveValue("23");
});
