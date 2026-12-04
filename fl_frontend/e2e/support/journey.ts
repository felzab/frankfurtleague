/**
 * E2E · the `test` every journey imports: Playwright's own, with the options a project sets.
 *
 * Options rather than constants per file, so one journey runs under both projects as each project's
 * own people (https://playwright.dev/docs/test-parameterize#parameterized-projects). Each is a
 * record of the made-up seed, and no two projects share one: a passkey or a code one
 * project made is never the other's to find.
 */
import path from "node:path";

import { test as base, expect } from "@playwright/test";

import { RUNNING } from "./madeUpLeague";
import { standInForTurnstile } from "./turnstileStandIn";

import type { Browser, BrowserContext, BrowserContextOptions, Page, Request } from "@playwright/test";

export type JourneyOptions = {
  /** An administrator's grant, whose passkey the desktop project sets up. */
  administrator: string;
  /** A referee's address that signs in on two devices, and then ends the other device's session. */
  twoDevices: string;
  /** A referee's address the account acts move to a new mailbox: desktop's alone, as those journeys are. */
  mover: string;
  /** A referee's address the account acts delete: desktop's alone, as those journeys are. */
  leaver: string;
  /** The schools the applicant's journeys apply as, one per way an application ends. `declined` is a club the form lists. */
  applicants: { accepted: string; declined: string };
  /**
   * The club the Austritt takes out of the running season, and the fixture its one opponent with a contact is told of:
   * desktop's alone, as that journey is.
   */
  departing: { team: string; fixture: string };
  /**
   * The club the administration enters into the planned season, and the kit colour its editor saves: desktop's alone, as
   * that journey is. The colour is none the seed's planned season holds nor the wish the applications pick, since a
   * season's colour is one team's and a colour given away would close.
   */
  entered: { team: string; colour: string };
  /** The pupil the administration edits in the running season's squads: desktop's alone, as that journey is. */
  kaderPupil: string;
  /**
   * A confirmed contact seat's address on a club of the running season, and what waits on it: the coming fixture whose
   * date it answers and whose line-up it owes, and the pupil whose confirmed registration it decides.
   */
  contact: { address: string; team: string; fixture: string; pupil: string };
  /** A club of the running season whose live registration link (`?token=…`) a pupil registers through, and the address of its confirmed contact seat, which admits them. */
  registering: { team: string; token: string; admitter: string };
  /** A confirmed referee's address, the played fixture whose report they owe, and the coming one whose booking they answer. */
  booked: { address: string; played: string; coming: string };
};

type JourneyFixtures = {
  /** The administrator's device, beside the one the journey's own person holds, already signed in. */
  administration: Page;
  /** A device beside the test's own, signed in as nobody: a second device of the journey's person, or another's. */
  secondDevice: Page;
  /**
   * A device like `secondDevice` whose browser is set to English rather than the project's German: the site pins its own
   * language, so a visitor whose browser asks for another meets the same pages.
   */
  englishDevice: Page;
};

/**
 * The end-to-end stack's own folder, where it files the mail it does not send and keeps its keys: by default the one
 * in this checkout's root, which `./scripts/ops/local.sh --e2e` makes and `--e2e --down` deletes. `E2E_DIR` names
 * another checkout's, so a run from a worktree reads the stack its primary checkout started.
 */
export const E2E_DIR = path.resolve(process.env.E2E_DIR ?? path.join(__dirname, "..", "..", "..", ".tmp-e2e"));

/**
 * The session the administrator's setup saves, which every administration journey opens with
 * (https://playwright.dev/docs/auth). Beside the stack's keys, which go when the stack goes and no failed run uploads:
 * it holds a live session of that stack.
 */
export const ADMINISTRATOR_STATE = path.join(E2E_DIR, "administrator.json");

/**
 * Waits for Next's prefetch of a match link of the made-up seed's running season, a request carrying the `_rsc`
 * search parameter. Next sends one, in production and once the link is in view, only after React has hydrated the
 * link (https://nextjs.org/docs/app/getting-started/linking-and-navigating#hydration-not-completed), and a full
 * document load of the same address never does, so the presses after it are client navigations, which the pop-up's
 * route intercepts, not full loads. Called before the load, so the prefetch cannot be missed.
 */
export function hydrated(page: Page): Promise<Request> {
  const match = new RegExp(`^/saisons/${RUNNING}/spiele/[0-9a-f]{24}$`);
  return page.waitForRequest((request) => {
    const url = new URL(request.url());
    return match.test(url.pathname) && url.searchParams.has("_rsc");
  });
}

/** The function a page's refusals reach the journey through, on every frame's `window`: a name no page of the site uses. */
const REFUSAL_BINDING = "journeyMeetsRefusal";

/**
 * Readies a context as every journey meets the site: Turnstile's stand-in, and each Content-Security-Policy refusal a
 * page of it meets, by its directive and the address refused, which the fixture that made the context then asserts
 * none of. A refusal that breaks no locator, such as of a stylesheet React Aria injects, passes every other assertion.
 * The browser fires `securitypolicyviolation` for each, bubbling to the document
 * (https://developer.mozilla.org/en-US/docs/Web/API/SecurityPolicyViolationEvent), and an init script, which runs in
 * every frame before any of the page's own scripts, forwards it to a binding.
 */
async function readyForJourney(context: BrowserContext): Promise<readonly string[]> {
  await standInForTurnstile(context);

  const refusals: string[] = [];
  await context.exposeBinding(REFUSAL_BINDING, (_source, refusal: string) => {
    refusals.push(refusal);
  });
  await context.addInitScript((binding) => {
    document.addEventListener("securitypolicyviolation", (event) => {
      const forward = Reflect.get(window, binding) as (refusal: string) => Promise<void>;
      void forward(`${event.effectiveDirective} ${event.blockedURI}`);
    });
  }, REFUSAL_BINDING);
  return refusals;
}

function expectNoRefusal(refusals: readonly string[]): void {
  expect(refusals, "the edge's Content-Security-Policy refused what a page of the journey asked for").toEqual([]);
}

/**
 * A browser context beside the test's own, built and closed in a fixture as Playwright's guide builds one for a second
 * role (https://playwright.dev/docs/auth#testing-multiple-roles-with-pom-fixtures), so a journey that fails closes it
 * too. The project's `use` options reach it as they reach every context the test's browser makes
 * (https://playwright.dev/docs/test-use-options#explicit-context-creation-and-option-inheritance).
 */
async function provideDevice(browser: Browser, options: BrowserContextOptions, use: (page: Page) => Promise<void>): Promise<void> {
  const device = await browser.newContext(options);
  const refusals = await readyForJourney(device);
  await use(await device.newPage());
  await device.close();
  expectNoRefusal(refusals);
}

export const test = base.extend<JourneyFixtures & JourneyOptions>({
  // Empty until a project sets them.
  administrator: ["", { option: true }],
  twoDevices: ["", { option: true }],
  mover: ["", { option: true }],
  leaver: ["", { option: true }],
  applicants: [{ accepted: "", declined: "" }, { option: true }],
  departing: [{ team: "", fixture: "" }, { option: true }],
  entered: [{ team: "", colour: "" }, { option: true }],
  kaderPupil: ["", { option: true }],
  contact: [{ address: "", team: "", fixture: "", pupil: "" }, { option: true }],
  registering: [{ team: "", token: "", admitter: "" }, { option: true }],
  booked: [{ address: "", played: "", coming: "" }, { option: true }],

  // The test's own context.
  context: async ({ context }, use) => {
    const refusals = await readyForJourney(context);
    await use(context);
    expectNoRefusal(refusals);
  },

  administration: async ({ browser }, use) => {
    await provideDevice(browser, { storageState: ADMINISTRATOR_STATE }, use);
  },

  secondDevice: async ({ browser }, use) => {
    await provideDevice(browser, {}, use);
  },

  englishDevice: async ({ browser }, use) => {
    await provideDevice(browser, { locale: "en-US" }, use);
  },
});
