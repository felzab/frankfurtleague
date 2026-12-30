import { expect } from "@playwright/test";

import { chooseWho } from "../support/actionLog";
import { chip, choose, enteredDialog, enteredQuestion, typeInto } from "../support/controls";
import { test } from "../support/journey";
import { PEOPLE } from "../support/madeUpLeague";
import { filedMessages, mailedMessage } from "../support/mailSink";
import { assertionsSigned, enrolPasskey, signInWithCode } from "../support/signIn";

import type { Locator, Page } from "@playwright/test";

/** The one owner, whom no other journey signs in as. */
const OWNER = PEOPLE.owner;

/** The administrator this journey hands the role to, whom no journey signs in as. */
const SUCCESSOR = PEOPLE.administrators.successor;

/** An address no record holds: an addition is stopped before it holds anything. */
const ADDED = "admin.neu@example.com";

/** A waiting row of „Angekündigt“, by what waits and on whose address. */
const waitingRow = (page: Page, kind: string, address: string): Locator =>
  page.getByRole("main").getByRole("row").filter({ hasText: address }).filter({ hasText: kind });

/** „Zurückziehen“ on a waiting row, the question's close awaited first, since the open question hides the rows. */
async function stop(page: Page, row: Locator): Promise<void> {
  await row.getByRole("button", { name: "Zurückziehen" }).click();
  const question = await enteredQuestion(page, "Änderung zurückziehen?");
  await question.getByRole("button", { name: "Zurückziehen" }).click();
  await expect(question).toBeHidden();
  await expect(row).toHaveCount(0);
}

test("the owner adds an administrator, stops the addition, and hands the role over", async ({ page, context }) => {
  await signInWithCode(page, OWNER);
  await enrolPasskey(page, context);
  const touches = await assertionsSigned(context);

  await page.goto("/admin/administrators");

  // A holder's change that was started for them waits in „Angekündigt“, which opens while one does, the owner's alone to stop.
  await expect(waitingRow(page, "Neue E-Mail-Adresse", PEOPLE.administrators.moving)).toBeVisible();

  // An addition: its person is told at the start and at the stop.
  const beforeTheAddition = await filedMessages();
  await page.getByRole("button", { name: "Administrator eintragen" }).click();
  const addition = await enteredDialog(page, "Administrator eintragen");
  await typeInto(addition.getByRole("textbox", { name: /^E-Mail-Adresse/ }), ADDED);
  await addition.getByRole("button", { name: "Administrator eintragen" }).click();
  await expect(addition).toBeHidden();
  const added = waitingRow(page, "Neuer Administrator", ADDED);
  await expect(added).toBeVisible();
  await mailedMessage(ADDED, "Neuer Zugang zur Verwaltung", beforeTheAddition);

  const beforeItsStop = await filedMessages();
  await stop(page, added);
  await mailedMessage(ADDED, "Angekündigte Änderung zurückgezogen", beforeItsStop);

  // A handover to a current administrator, at once.
  const beforeTheHandover = await filedMessages();
  await page.getByRole("button", { name: "Leitung übergeben" }).click();
  const handover = await enteredDialog(page, "Leitung übergeben");
  await choose(page, handover, /^Neu/, SUCCESSOR);
  await handover.getByRole("button", { name: "Leitung übergeben" }).click();
  await expect(handover).toBeHidden();
  await mailedMessage(SUCCESSOR, "Übergabe der Leitung", beforeTheHandover);

  // Read back from the server: the role moved, its last holder stays an administrator, and every press took its own touch.
  await page.reload();
  const rowOf = (address: string) => page.getByRole("main").getByRole("row").filter({ hasText: address });
  await expect(chip(rowOf(SUCCESSOR), "Leitung")).toBeVisible();
  await expect(chip(rowOf(OWNER), "Verwaltung")).toBeVisible();
  await expect(page.getByRole("button", { name: "Administrator eintragen" })).toHaveAccessibleDescription("Nur für die Leitung");
  expect(await assertionsSigned(context), "an act on Administratoren ran with no touch of its own").toBe(touches + 3);

  // The log names the owner by address, and the row by what it was about.
  await page.goto("/admin/log");
  await chooseWho(page, page.getByRole("main"), OWNER);
  const logged = page.getByRole("main").getByRole("row");
  await expect(logged.filter({ hasText: `Eintragung zurückgezogen · ${ADDED}` })).toBeVisible();
  await expect(logged.filter({ hasText: `Leitung übergeben · ${SUCCESSOR}` })).toBeVisible();
});
