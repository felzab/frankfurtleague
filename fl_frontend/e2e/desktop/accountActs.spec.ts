import { expect } from "@playwright/test";

import { enteredQuestion, typeInto } from "../support/controls";
import { test } from "../support/journey";
import { PEOPLE } from "../support/madeUpLeague";
import { filedMessages, mailedLink } from "../support/mailSink";
import { expectAccountPageOf, expectLandedAt, PERSON_LANDING, sessionCookies, signInWithCode, signInWithCodeHere } from "../support/signIn";

import type { Page } from "@playwright/test";

/** A referee's address these acts move to a new mailbox, no other journey's to sign in as. */
const MOVER = PEOPLE.projects.desktop.mover.address;

/** A referee's address these acts delete, no other journey's to sign in as. */
const LEAVER = PEOPLE.projects.desktop.leaver.address;

async function signIn(page: Page, address: string): Promise<void> {
  await signInWithCode(page, address);
  await expectLandedAt(page, PERSON_LANDING);
}

test("a person changes their address: the address on file confirms first, then the new mailbox", async ({ page, context }) => {
  // A mailbox of their own the change moves them to.
  const newAddress = MOVER.replace("@", ".neu@");
  await signIn(page, MOVER);

  // Konto's address box: the new address, and the link it sends.
  await page.goto("/account/signin");
  const before = await filedMessages();
  await typeInto(page.getByLabel("Neue E-Mail-Adresse"), newAddress);
  // The start's own end, before any mail is waited for: the box stands as the pending change, which a refusal never
  // shows.
  await page.getByRole("button", { name: "Link senden" }).click();
  await expect(page.getByRole("main").getByRole("button", { name: "Änderung zurückziehen" })).toBeVisible();

  // The address on file's link asks it first, naming the address the change goes to.
  const previousLink = await mailedLink(MOVER, "Änderung bestätigen", before);
  await page.goto(previousLink);
  await expect(page.getByRole("main").getByRole("heading", { name: "Änderung bestätigen" })).toBeVisible();
  await expect(page.getByRole("main").getByText(newAddress, { exact: true })).toBeVisible();
  const afterTheFirst = await filedMessages();
  await page.getByRole("button", { name: "Bestätigen" }).click();
  // The press's own end, on the done page it leads to: the answer forgets the link, whose page would read as no longer
  // valid, and the done page draws the end whatever a reload asks.
  await expect(page).toHaveURL((url) => url.pathname === "/confirm/address/done");
  await expect(page.getByRole("main").getByRole("heading", { name: "Änderung bestätigt", exact: true })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Zum Konto" })).toBeVisible();

  // Only now the new mailbox is asked; its confirmation makes the change take effect.
  const newLink = await mailedLink(newAddress, "E-Mail-Adresse bestätigen", afterTheFirst);
  await context.clearCookies();
  await page.goto(newLink);
  await expect(page.getByRole("main").getByRole("heading", { name: "E-Mail-Adresse bestätigen" })).toBeVisible();
  await page.getByRole("button", { name: "Bestätigen" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/confirm/address/done");
  await expect(page.getByRole("main").getByRole("heading", { name: "Adresse bestätigt", exact: true })).toBeVisible();
  // In the page's own end: the classic header holds a link to the sign-in of its own on a desktop.
  const signInHere = page.getByRole("main").getByRole("link", { name: "Anmelden" });
  await expect(signInHere).toBeVisible();

  // The change took effect, which the done page's title states whatever the backend answered: the new address signs
  // in, and its account page names it.
  await signInHere.click();
  await expect(page).toHaveURL((url) => url.pathname === "/signin");
  await signInWithCodeHere(page, newAddress);
  // The referee row moved with the address, so the new one lands where the old one did.
  await expectLandedAt(page, PERSON_LANDING);
  await expectAccountPageOf(page, newAddress);
});

test("the person deletes their account from the mailed link, signed out when it opens", async ({ page, context, baseURL }) => {
  await signIn(page, LEAVER);

  // Konto's deletion box mails the link; its dialog asks first.
  await page.goto("/account/signin");
  const before = await filedMessages();
  await page.getByRole("button", { name: "Konto löschen" }).click();
  await (await enteredQuestion(page, "Konto löschen?")).getByRole("button", { name: "Löschen" }).click();
  const link = await mailedLink(LEAVER, "Konto löschen", before);

  // Opened signed out, the link leads through the sign-in and back to itself.
  await context.clearCookies();
  await page.goto(link);
  await page.getByRole("main").getByRole("link", { name: "Anmelden" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/signin" && url.searchParams.has("return"));
  await signInWithCodeHere(page, LEAVER);
  // The code's landing goes on to the address the link asked for.
  await expectLandedAt(page, "/erasure");
  // The token rides in the page's cookie, never in an address the sign-in or its bot check could read.
  await expect(page).toHaveURL((url) => url.search === "");

  // The list of what goes names the account's address, as the value of its row.
  const erasure = page.getByRole("main");
  await expect(erasure.getByRole("heading", { name: "Konto löschen" })).toBeVisible();
  await expect(erasure.getByRole("definition").filter({ hasText: LEAVER })).toHaveText(LEAVER);

  // The deletion leads to the page that needs no session.
  await page.getByRole("main").getByRole("button", { name: "Konto löschen" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/erasure/done");
  await expect(page.getByRole("main").getByRole("heading", { name: "Konto gelöscht" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("link", { name: "Zur Startseite" })).toBeVisible();

  // The session goes with the account: the browser holds its cookie no longer, and an area's page sends it to sign in.
  // A cookie left standing is nothing a person sees, so only this journey holds its expiry.
  expect(await sessionCookies(context, baseURL), "the deletion left the session's cookie in the browser").toEqual([]);
  await page.goto("/area");
  await expect(page).toHaveURL((url) => url.pathname === "/signin");

  // Opened again signed out, the spent link says it is dead rather than asking for a sign-in it would not repair.
  await page.goto(link);
  await expect(page.getByRole("main").getByRole("heading", { name: "Link nicht mehr gültig" })).toBeVisible();
});
