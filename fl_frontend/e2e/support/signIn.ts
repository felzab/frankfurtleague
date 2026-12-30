import { expect } from "@playwright/test";

import { typeInto } from "./controls";
import { filedMessages, mailedCode } from "./mailSink";

import type { BrowserContext, Locator, Page } from "@playwright/test";

/**
 * The step every send under its address's hourly cap shows in the address step's place, a code mailed or the gate
 * refusing one, by its heading.
 */
const codeStep = (page: Page): Locator => page.getByRole("main").getByRole("heading", { name: "Prüfe dein Postfach" });

/** Asks for a code on `/signin`, as far as the step a send that mailed one shows. */
export async function askForCode(page: Page, address: string): Promise<void> {
  await page.goto("/signin");
  await sendFromHere(page, address);
  await expect(codeStep(page)).toBeVisible();
}

/** Signs in with the code the stack mails `address`, on the sign-in page the browser stands on, its return address kept. */
export async function signInWithCodeHere(page: Page, address: string): Promise<void> {
  const before = await filedMessages();
  await sendFromHere(page, address);
  await expect(codeStep(page)).toBeVisible();
  const code = await mailedCode(address, before);
  // Typed into the code's one input, a digit at a time as a person's typing is; the sixth sends the code by itself.
  await page.getByRole("textbox", { name: "Code aus der E-Mail" }).pressSequentially(code);
}

/** Presses „Code senden“ for `address` on the sign-in page the browser stands on. */
async function sendFromHere(page: Page, address: string): Promise<void> {
  // The text box by its role: a label match takes any element whose name holds the words, such as a status card's
  // „E-Mail-Adresse bestätigen“ still in the document from the page before.
  await typeInto(page.getByRole("textbox", { name: /^E-Mail-Adresse/ }), address);
  await page.getByRole("button", { name: "Code senden" }).click();
}

/** Signs in on `/signin` with the code the stack mails `address`. */
export async function signInWithCode(page: Page, address: string): Promise<void> {
  await page.goto("/signin");
  await signInWithCodeHere(page, address);
}

/**
 * Where a journey's own person of the made-up seed lands once signed in: a confirmed referee no fixture books, so their
 * one place is the referee's, whose address stays put for a referee in no season.
 */
export const PERSON_LANDING = "/area/schiedsrichter";

/**
 * Where every administrator lands: each the seed grants holds nothing else, so the administration is their one place,
 * and `/admin` draws the Übersicht of the season it works in by standard, the seed's running one.
 */
export const ADMINISTRATION_LANDING = "/admin";

/**
 * Waits until a code sign-in has landed at `landing`, a pattern where the path holds an id the seed mints anew, since the
 * navigation may pass through `/area` and an address asked for before it lands aborts one of the two.
 */
export async function expectLandedAt(page: Page, landing: string | RegExp): Promise<void> {
  await expect(page).toHaveURL((url) => (typeof landing === "string" ? url.pathname === landing : landing.test(url.pathname)));
}

/** Signs in as a person of the made-up seed, and waits for their landing. */
export async function signInAsPerson(page: Page, address: string): Promise<void> {
  await signInWithCode(page, address);
  await expectLandedAt(page, PERSON_LANDING);
}

/**
 * The session cookies the browser holds for the site, by name: the library's, under whatever prefix the origin gives
 * it, as the proxy matches it.
 */
export async function sessionCookies(context: BrowserContext, site: string | undefined): Promise<string[]> {
  return (await context.cookies(String(site))).map((cookie) => cookie.name).filter((name) => name.endsWith(".session_token"));
}

/** Konto's Anmeldung renders for a session alone: without one it sends the visitor to `/signin`. */
export async function expectAccountPageOf(page: Page, address: string): Promise<void> {
  await page.goto("/account/signin");

  await expect(page).toHaveURL((url) => url.pathname === "/account/signin");
  // The page's own E-Mail-Adresse box, in `main`: the rail's account row outside it names the address too.
  await expect(page.getByRole("main").getByText(address, { exact: true })).toBeVisible();
}

/** The relying party the local `AUTH_URL` names. */
const RELYING_PARTY = "localhost";

/**
 * The assertions the browser's authenticator has signed for the site, its counter rising by one on each, so a press
 * behind the touch moves it by exactly one.
 */
export async function assertionsSigned(context: BrowserContext): Promise<number> {
  return (await context.credentials.get({ rpId: RELYING_PARTY })).reduce((signed, passkey) => signed + passkey.signCount, 0);
}

/**
 * An administrator's first passkey, set up where a code-borne sign-in lands, in Playwright's virtual authenticator, which
 * answers with the user-verified flag and a discoverable credential as the site requires.
 */
export async function enrolPasskey(page: Page, context: BrowserContext): Promise<void> {
  // The code alone does not open the Verwaltung: an administrator's first sign-in sets up a passkey.
  await expect(page).toHaveURL((url) => url.pathname === "/signin/passkey");

  // Installed only now, on the page whose ceremony it answers, and the page loaded again under it.
  await context.credentials.install();
  await page.reload();
  await page.getByRole("button", { name: "Passkey einrichten" }).click();
  // Where every administrator lands, which a session short of the passkey would leave for the passkey step. Waited for
  // to the end of its in-stream redirect, so the journey's next address interrupts nothing.
  await expect(page).toHaveURL((url) => url.pathname === ADMINISTRATION_LANDING);
}
