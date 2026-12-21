import { expect } from "@playwright/test";

import { box, enteredDialog, save, saveBar, spotPupils, toast } from "./support/controls";
import { test } from "./support/journey";
import { RUNNING } from "./support/madeUpLeague";
import { expectLandedAt, signInWithCode } from "./support/signIn";

import type { Locator, Page } from "@playwright/test";

/** A lone seat's landing, its team's Übersicht, under the team's id, which the seed mints anew on every run. */
const TEAM_LANDING = new RegExp(`^/area/team/[0-9a-f]{24}/${RUNNING}$`);

/** How many of the line-up start, every spot of the pitch, and how many stand on the bench. */
const STARTING = 11;
const BENCH = 2;

/** The page's title, which every rail page writes in its strip, and on a phone at the top of its content. */
const titleOf = (page: Page, name: string): Locator => page.getByRole("main").getByRole("heading", { level: 1, name, exact: true });

/**
 * One of the team's pages through the frame's menu: the rail on a desktop; on a phone the bar under the page, or the
 * „Mehr“ sheet for a page the bar has no place for.
 */
async function openPage(page: Page, name: string): Promise<void> {
  // Each is a navigation landmark, and only the one the width shows is in the accessibility tree.
  const menu = page.getByRole("navigation");
  const entry = menu.getByRole("link", { name, exact: true });
  const more = menu.getByRole("button", { name: "Mehr", exact: true });
  await expect(entry.or(more).first()).toBeVisible();
  if (await entry.isVisible()) await entry.click();
  else {
    await more.click();
    await (await enteredDialog(page, "Mehr")).getByRole("link", { name, exact: true }).click();
  }
  await expect(titleOf(page, name)).toBeVisible();
}

test("a contact answers the date, admits the pupil and enters the line-up", async ({ page, contact: { address, team, spiel, pupil } }) => {
  await signInWithCode(page, address);
  // The seat is the person's one place, so the sign-in lands on its Übersicht.
  await expectLandedAt(page, TEAM_LANDING);
  await expect(titleOf(page, "Übersicht")).toBeVisible();

  // The open work: the date to answer, the line-up it owes, and the registration waiting on the team.
  const spielbestaetigungen = box(page, "Termine");
  const spielLink = page.getByRole("link", { name: spiel, exact: true });
  await expect(spielbestaetigungen.getByRole("link", { name: spiel, exact: true })).toBeVisible();
  await expect(box(page, "Aufstellungen").getByRole("link", { name: spiel, exact: true })).toBeVisible();
  // The card names the pupil, and its title is the one link to the list.
  await expect(box(page, "Registrierungen").getByText(pupil, { exact: true })).toBeVisible();

  // „Zusagen“ acts at once: its toast, and the answered date leaves the box. A card row carries no role, so the row is
  // the innermost element holding both the fixture's link and a „Zusagen“, the last of them in the document's order.
  const agree = spielbestaetigungen
    .locator("*")
    .filter({ has: spielLink })
    .filter({ has: page.getByRole("button", { name: "Zusagen" }) })
    .last()
    .getByRole("button", { name: "Zusagen" });
  await agree.click();
  await expect(toast(page, "Zugesagt")).toBeVisible();
  await expect(spielbestaetigungen.getByRole("link", { name: spiel, exact: true })).toHaveCount(0);

  // The registration's row opens its dialog, titled by the pupil's name, whose „Aufnehmen“ admits at once: its toast,
  // and the row leaves the list.
  await openPage(page, "Registrierungen");
  const registrierung = page.getByRole("main").getByRole("row").filter({ hasText: pupil });
  await registrierung.getByRole("button", { name: pupil, exact: true }).click();
  await (await enteredDialog(page, pupil)).getByRole("button", { name: "Aufnehmen", exact: true }).click();
  await expect(toast(page, "Aufgenommen")).toBeVisible();
  await expect(registrierung).toHaveCount(0);

  // The pupil stands in the Kader, waiting on the league's release as every admission does.
  await openPage(page, "Kader");
  await expect(page.getByRole("main").getByRole("row").filter({ hasText: pupil })).toContainText("Nicht freigegeben");

  // The answered date leaves the line-up as the one thing the match still needs from the club. A match row's link is
  // named by everything it shows, its two clubs among it.
  await openPage(page, "Spiele");
  const spielRow = page.getByRole("main").getByRole("link", { name: new RegExp(spiel.replace(" vs. ", ".*")) });
  await expect(spielRow).toContainText("Aufstellung fehlt");
  await spielRow.click();
  // The line-up is the club's own, so its title names the club, not the pairing.
  await expect(titleOf(page, `Aufstellung ${team}`)).toBeVisible();

  // A new line-up opens on a formation, its eleven spots free, each line of the pitch a group named by its position.
  const aufstellung = box(page, "Aufstellung");
  const pitch = aufstellung.getByRole("group", { name: /^(Tor|Abwehr|Mittelfeld|Angriff)$/ });
  const free = aufstellung.getByRole("button", { name: "Aufstellen", exact: true });
  /** Names a pupil through the free spot or the „+“ `place` is, past the one just admitted, who waits for his release, locked. */
  const lineUp = async (place: Locator) => {
    await place.click();
    await (await spotPupils(page)).filter({ hasNotText: "Nicht freigegeben" }).first().click();
  };
  // Each spot filled before the next is pressed: a press landing before the choice would open the same spot again.
  for (let count = 1; count <= STARTING; count++) {
    await lineUp(pitch.getByRole("button", { name: "Aufstellen", exact: true }).first());
    await expect(pitch.getByRole("button", { name: "Aufstellen", exact: true })).toHaveCount(STARTING - count);
  }
  // „Bank“'s „+“, the one „Aufstellen“ left once the pitch is full.
  const bank = aufstellung.getByRole("heading", { name: /^Bank\s*\d+$/ });
  for (let count = 1; count <= BENCH; count++) {
    await lineUp(free);
    await expect(bank).toHaveText(new RegExp(`^Bank\\s*${String(count)}$`));
  }

  const bar = saveBar(page);
  await expect(bar.getByText("Startelf 11 von 11", { exact: true })).toBeVisible();
  await save(page);

  // Read back from the server: every spot held, and two on the bench.
  await page.reload();
  await expect(pitch.getByRole("button")).toHaveCount(STARTING);
  await expect(pitch.getByRole("button", { name: "Aufstellen", exact: true })).toHaveCount(0);
  await expect(bank).toHaveText(new RegExp(`^Bank\\s*${String(BENCH)}$`));
  await expect(bar.getByText("Startelf 11 von 11", { exact: true })).toBeVisible();
});
