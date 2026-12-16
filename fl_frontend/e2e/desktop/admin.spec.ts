import { expect } from "@playwright/test";

import { enteredDialog, save, saveBar, scrollsSideways, typeInto } from "../support/controls";
import { ADMINISTRATOR_STATE, test } from "../support/journey";
import { PEOPLE, RUNNING } from "../support/madeUpLeague";

import type { Page } from "@playwright/test";

test.use({ storageState: ADMINISTRATOR_STATE });

/** The seed's longest venue name, which no width of the page may break. */
const LONG_NAME = PEOPLE.venues.longest;

/** The venue this journey creates, once per run of the stack, which is seeded afresh for each. */
const NEW_SPIELORT = "Sportplatz Ulmenring";

/**
 * The running season's match 6, today at 16:00 and today's only one at its venue and with its referee, so a later
 * kick-off meets no clash; the Spiele list is opened on its matchday by address, whichever it would open on by itself.
 */
const RESCHEDULED = PEOPLE.matchEditor.rescheduled;
const SPIELTAG = "gruppenphase-2";
// The match card's link is named by all its words, the date and the plaques among them, as the Spielplan's is.
const PAARUNG = new RegExp(RESCHEDULED.replace(" vs. ", ".*"));

/** The match's id, read off its card on its matchday's tab of the season's Spiele list, whose link opens its editor. */
async function spielId(page: Page): Promise<string> {
  await page.goto(`/admin/saisons/${RUNNING}/spiele?tab=${SPIELTAG}`);
  const href = await page.getByRole("main").getByRole("link", { name: PAARUNG }).getAttribute("href");
  const id = new RegExp(`^/admin/saisons/${RUNNING}/spiele/([0-9a-f]{24})$`).exec(href ?? "")?.[1];
  if (id === undefined) throw new Error(`no editor link for ${PAARUNG} on the Spiele list's ${SPIELTAG} tab`);
  return id;
}

test("an administrator creates a venue over the Spielorte list, moves a match's kick-off in its editor and opens its matchday's", async ({
  page,
}) => {
  // --- Spielorte ---------------------------------------------------------------------------------

  await page.goto("/admin/spielorte");
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Spielorte" })).toBeVisible();

  // A long name wraps in its row and pushes nothing sideways.
  await expect(page.getByRole("main").getByRole("cell", { name: LONG_NAME })).toBeVisible();
  expect(await scrollsSideways(page), "the page or its list scrolls sideways on desktop").toBe(false);

  await page.getByRole("button", { name: "Spielort anlegen" }).click();
  const dialog = await enteredDialog(page);
  // By the label's start: a required field's label ends in its asterisk.
  await typeInto(dialog.getByRole("textbox", { name: /^Name/ }), NEW_SPIELORT);
  await typeInto(dialog.getByRole("textbox", { name: /^Straße/ }), "Ulmenring");
  await typeInto(dialog.getByRole("textbox", { name: /^Nr\./ }), "3");
  await typeInto(dialog.getByRole("textbox", { name: /^PLZ/ }), "60431");
  await typeInto(dialog.getByRole("textbox", { name: /^Mietpreis/ }), "35");
  await dialog.getByRole("button", { name: "Spielort anlegen" }).click();

  // The dialog closes once the venue is created, and the list behind it reads it at once.
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("main").getByRole("cell", { name: NEW_SPIELORT })).toBeVisible();

  // --- The match editor --------------------------------------------------------------------------

  const editor = `/admin/saisons/${RUNNING}/spiele/${await spielId(page)}`;
  await page.goto(editor);
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: RESCHEDULED })).toBeVisible();

  // The kick-off's hour, then its minutes: the segmented field moves on by itself after two digits.
  const time = page.getByRole("group", { name: /^Uhrzeit/ });
  await time.getByRole("spinbutton").first().click();
  await page.keyboard.type("1830");
  await expect(saveBar(page).getByText("1 Änderung", { exact: true })).toBeVisible();
  await save(page);

  // Read back from the server: the match now kicks off at 18:30.
  await page.reload();
  await expect(time.getByRole("spinbutton").first()).toHaveText("18");
  await expect(time.getByRole("spinbutton").nth(1)).toHaveText("30");

  // --- The matchday editor -----------------------------------------------------------------------

  // The matchday's „Bearbeiten“ leads to an editor page of its own, named as its tab is, on its one read.
  await page.goto(`/admin/saisons/${RUNNING}/spiele?tab=${SPIELTAG}`);
  await page.getByRole("main").getByRole("link", { name: "Bearbeiten", exact: true }).click();
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "2. Spieltag" })).toBeVisible();
  await expect(page.getByRole("group", { name: /^Beginn/ })).toBeVisible();
});

test("a menu whose entry led to Konto is gone on the way back, and the rail's next press lands", async ({ page, context }) => {
  await page.goto("/admin/spielorte");
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Spielorte" })).toBeVisible();

  await page.getByRole("button", { name: PEOPLE.administrators.setup }).click();
  const menu = await enteredDialog(page);

  // Held still, since a fade that ends before Konto replaces the page is never cut off, and the press would prove nothing.
  const devtools = await context.newCDPSession(page);
  await devtools.send("Animation.setPlaybackRate", { playbackRate: 0 });
  await menu.getByText("Konto", { exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/account/signin");
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Anmeldung" })).toBeVisible();
  await devtools.send("Animation.setPlaybackRate", { playbackRate: 1 });

  await page.goBack();
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Spielorte" })).toBeVisible();
  // Read before the press, since Playwright scrolls a covered entry clear of what covers it.
  await expect(menu).toBeHidden();
  await page.getByRole("navigation", { name: "Hauptmenü" }).getByRole("link", { name: "Administratoren", exact: true }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/admin/administrators");
  await expect(page.getByRole("main").getByRole("heading", { level: 1, name: "Administratoren" })).toBeVisible();
});
