import { expect } from "@playwright/test";

import { apply, confirmSeat, openBewerbung, personOf, SEATS, SUBJECT } from "./support/bewerbung";
import { choose, enteredDialog, typeInto } from "./support/controls";
import { test } from "./support/journey";
import { PLANNED } from "./support/madeUpLeague";
import { filedMessages, mailedLink, mailedMessage } from "./support/mailSink";

import type { Page } from "@playwright/test";

/** The page's title strip, where the record's status chip stands beside its name, rather than the same word anywhere on the page. */
const strip = (page: Page) => page.getByRole("main").locator("header", { has: page.getByRole("heading", { level: 1 }) });

test("a new school applies, every seat confirms, and the administration accepts it", async ({
  page,
  englishDevice,
  administration,
  applicants,
}) => {
  // A whole application in one case, the form, three seats confirmed from their mails and the acceptance: the phone's WebKit
  // takes up to 27 s on an ordinary runner, so the default 30 s leaves a slower runner no room.
  test.slow();
  const school = applicants.accepted;
  const before = await filedMessages();

  // The landing's way in while the window is open.
  await page.goto("/");
  await page.getByRole("main").getByRole("link", { name: "Zur Bewerbung" }).first().click();
  await expect(page).toHaveURL((url) => url.pathname === "/bewerbung");
  await apply(page, school, { isListed: false });

  // Each person's own link, in the seat mail every seat is sent. The Stellvertretung's browser is set to English, and the
  // birthdate's year passes through days before the field's earliest as it is typed.
  for (const seat of SEATS) {
    const device = seat === "stellvertretung" ? englishDevice : page;
    await confirmSeat(device, await mailedLink(personOf(school, seat).address, SUBJECT.seat, before));
  }

  // The application stands complete, and the acceptance sets what the form never asked: a new school's Kürzel.
  await openBewerbung(administration, school);
  await expect(strip(administration).getByText("Vollständig", { exact: true })).toBeVisible();
  const decided = await filedMessages();
  await administration.getByRole("main").getByRole("button", { name: "Annehmen", exact: true }).click();
  const dialog = await enteredDialog(administration, "Bewerbung annehmen");
  await choose(administration, dialog, /^Gruppe/, /^Gruppe A/);
  // The box opens on the wish, and a colour given away closes on the form every later application fills.
  await choose(administration, dialog, /Trikotfarbe/, "Nicht hinterlegt");
  await typeInto(dialog.getByRole("textbox", { name: /^Kürzel/ }), school.slice(0, 3).toUpperCase());
  await dialog.getByRole("button", { name: "Annehmen", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(strip(administration).getByText("Angenommen", { exact: true })).toBeVisible();

  // Every seat is told, and the school now is a team of the season, whose editor the application leads to.
  for (const seat of SEATS) await mailedMessage(personOf(school, seat).address, SUBJECT.accepted, decided);
  await administration.getByRole("main").getByRole("link", { name: "Zum Team" }).click();
  await expect(administration).toHaveURL((url) => url.pathname.startsWith(`/admin/saisons/${PLANNED}/teams/`));
  await expect(administration.getByRole("main").getByRole("heading", { level: 1, name: school })).toBeVisible();
});

test("a listed school is rejected, and who proved their address reads the reason", async ({ page, administration, applicants }) => {
  const school = applicants.declined;
  const reason = "Die Saison ist schon voll.";

  await page.goto(`/bewerbung/${PLANNED}`);
  const before = await filedMessages();
  await apply(page, school, { isListed: true });
  const confirmed = personOf(school, "ansprechperson").address;
  await confirmSeat(page, await mailedLink(confirmed, SUBJECT.seat, before));

  // A rejection waits for no further confirmation.
  await openBewerbung(administration, school);
  const decided = await filedMessages();
  await administration.getByRole("main").getByRole("button", { name: "Ablehnen", exact: true }).click();
  const dialog = await enteredDialog(administration, "Bewerbung ablehnen");
  await typeInto(dialog.getByRole("textbox", { name: /^Grund/ }), reason);
  await dialog.getByRole("button", { name: "Ablehnen", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(strip(administration).getByText("Abgelehnt", { exact: true })).toBeVisible();

  for (const seat of SEATS) {
    const { address } = personOf(school, seat);
    const mail = await mailedMessage(address, SUBJECT.declined, decided);
    expect(mail.join("\n").includes(reason), `the reason in the mail to the ${seat}`).toBe(address === confirmed);
  }
});
