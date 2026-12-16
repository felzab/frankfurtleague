import { expect } from "@playwright/test";

import { chooseWho } from "../support/actionLog";
import { SUBJECT } from "../support/bewerbung";
import { ADMINISTRATOR_STATE, test } from "../support/journey";
import { PEOPLE, PLANNED } from "../support/madeUpLeague";
import { MAIL_WAIT_MS, mailedMessage } from "../support/mailSink";

test.use({ storageState: ADMINISTRATOR_STATE });

/**
 * The scheduler's own delay from the frontend's boot to its first pass, spelled again here under the scheduler's name
 * for it: its module is server code, which a journey does not load.
 */
const FIRST_PASS_DELAY_MS = 60 * 1000;

/** The first pass's notice may take the delay, then as long as any sent mail is waited for. */
const FIRST_PASS_WAIT_MS = FIRST_PASS_DELAY_MS + MAIL_WAIT_MS;

/** Whatever the sink holds: the pass filed it before any journey here could take a reading. */
const SINCE_THE_START = new Set<string>();

/** The referee the pass tells, and the start of the notice's subject. */
const SCHIEDSRICHTER = PEOPLE.firstPass.referee.address;
const NOTICE = "Nicht mehr eingeteilt: Spiel am";

test("the first pass deletes what lapsed, tells whom it owes, and logs each deletion", async ({ page }, testInfo) => {
  // The first pass runs a minute after the boot and the next an hour later, so the case reads what the seed left, once,
  // whichever project ran before it; the budget grows by the wait, so the wait ends first and reports what it awaited.
  testInfo.setTimeout(testInfo.timeout + FIRST_PASS_WAIT_MS);
  // The referee's notice comes of the job after those that delete, so every deletion stands once it is filed.
  const notice = await mailedMessage(SCHIEDSRICHTER, NOTICE, SINCE_THE_START, { timeout: FIRST_PASS_WAIT_MS });

  await test.step("an application whose 14 days lapsed is deleted, and the seat that confirmed told", async () => {
    await mailedMessage(PEOPLE.firstPass.erased.address, SUBJECT.deleted, SINCE_THE_START);

    await page.goto(`/admin/saisons/${PLANNED}/bewerbungen`);
    // A row the pass leaves first: a list not yet drawn holds no lapsed one either.
    await expect(page.getByRole("main").getByRole("link", { name: PEOPLE.firstPass.applications.left, exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByRole("link", { name: PEOPLE.firstPass.applications.lapsed, exact: true })).toHaveCount(0);
  });

  await test.step("the referee booked on a departed club's fixture is told", () => {
    expect(notice.join("\n"), "the fixture the referee no longer whistles").toContain(PEOPLE.firstPass.lifted);
  });

  await test.step("each deletion the pass made stands in the Protokoll, by its school or its count, and names nobody", async () => {
    await page.goto("/admin/log");
    const main = page.getByRole("main");
    await chooseWho(page, main, "Automatisch");

    const rows = main.getByRole("row");
    await expect(rows.filter({ hasText: `Nach Frist gelöscht · Bewerbungen: ${PEOPLE.firstPass.applications.lapsed}` })).toBeVisible();
    await expect(rows.filter({ hasText: "Nach Frist gelöscht · Spieler: 1" })).toBeVisible();
  });
});
