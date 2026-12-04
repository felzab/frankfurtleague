import { expect } from "@playwright/test";

import { enteredQuestion } from "./support/controls";
import { test } from "./support/journey";
import { expectLandedAt, PERSON_LANDING, sessionCookies, signInWithCode } from "./support/signIn";

import type { Page } from "@playwright/test";

async function signIn(page: Page, address: string): Promise<void> {
  await signInWithCode(page, address);
  await expectLandedAt(page, PERSON_LANDING);
}

test("„Alle anderen abmelden“ ends a second device's session and keeps this one", async ({ page, secondDevice, baseURL, twoDevices }) => {
  await signIn(secondDevice, twoDevices);
  await signIn(page, twoDevices);

  await page.goto("/account/security");
  // Both sessions alive before the press, so the press is seen ending one rather than finding one already gone.
  await expect(page.getByRole("main").getByText("Du bist auf 2 Geräten angemeldet.")).toBeVisible();
  await page.getByRole("button", { name: "Alle anderen abmelden" }).click();
  await (await enteredQuestion(page, "Alle anderen abmelden?")).getByRole("button", { name: "Abmelden" }).click();
  // The press's end: the count names this device alone, where it named two before.
  await expect(page.getByRole("main").getByText("Du bist auf 1 Gerät angemeldet.")).toBeVisible();
  // The page's own guard sends the ended session to the sign-in. Judged on the whole path, since `/account/signin`
  // itself ends in `/signin`.
  await secondDevice.goto("/account/signin");
  await expect(secondDevice).toHaveURL((url) => url.pathname === "/signin");
  expect(await sessionCookies(secondDevice.context(), baseURL), "the other device still holds its ended session's cookie").toEqual([]);
  await page.goto("/account/signin");
  await expect(page).toHaveURL((url) => url.pathname === "/account/signin");
});
