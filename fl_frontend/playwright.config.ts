import { defineConfig, devices } from "@playwright/test";

import { nameOf, PEOPLE } from "./e2e/support/madeUpLeague";

import type { JourneyOptions } from "./e2e/support/journey";

/**
 * The end-to-end stack's `AUTH_URL`, whose host is also the passkeys' relying party: the stack is the production images
 * behind nginx, raised before a run, so no `webServer` starts one.
 */
const BASE_URL = "http://localhost:3000";

/**
 * The specs at the top of `e2e/`, which every viewport runs: Playwright matches a string pattern against the whole path,
 * any folders before it, so `*.spec.ts` alone would reach every folder below and the folder's name anchors it.
 */
const EVERY_PROJECT = "e2e/*.spec.ts";

/**
 * The options of the journeys both projects run: a project's people, clubs, fixtures and link as the seed writes them,
 * beside the new school its applicant journey types.
 */
function optionsOf(project: typeof PEOPLE.projects.phone, accepted: string): JourneyOptions {
  return {
    twoDevices: project.twoDevices.address,
    applicants: { accepted, declined: project.applicants.declined },
    contact: {
      address: project.contact.ansprechperson.address,
      team: project.contact.team,
      spiel: project.contact.spiel,
      pupil: nameOf(project.contact.pupil),
    },
    registering: { team: project.registering.team, token: project.registering.token, admitter: project.registering.admitter.address },
    booked: { address: project.booked.referee.address, played: project.booked.played, coming: project.booked.coming },
  };
}

export default defineConfig<JourneyOptions>({
  testDir: "./e2e",
  // Under a `.tmp-*` folder, which `.gitignore` covers; the administrator's session stays with the stack's keys instead.
  outputDir: "../.tmp-playwright/results",
  fullyParallel: false,
  // The journeys one at a time, in file order: each reads and writes the one seeded database and its one mail sink.
  workers: 1,
  // A journey passing on its second try failed on its first, which a retry would report as green.
  retries: 0,
  // A `test.only` left in a commit would run one journey and pass the job.
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI
    ? [["github"], ["list"], ["html", { open: "never", outputFolder: "../.tmp-playwright/report" }]]
    : [["list"], ["html", { open: "never", outputFolder: "../.tmp-playwright/report" }]],
  use: {
    baseURL: BASE_URL,
    // The league's own: dates, numbers and the sign-in's day are German whatever the machine's settings.
    locale: "de-DE",
    timezoneId: "Europe/Berlin",
    trace: "retain-on-failure",
  },
  projects: [
    // A setup project, as Playwright's guide names one (https://playwright.dev/docs/auth): every administration journey of
    // both projects reads the session it saves.
    {
      name: "administrator",
      testMatch: "support/administrator.setup.ts",
      use: devices["Desktop Chrome"],
    },
    {
      name: "desktop",
      dependencies: ["administrator"],
      // The passkey journeys run here, never on the phone: Playwright's WebKit hands `@simplewebauthn/browser` a
      // `PublicKeyCredential` it refuses, so there they would test Playwright's stand-in rather than WebKit.
      testMatch: [EVERY_PROJECT, "desktop/**/*.spec.ts"],
      use: {
        ...devices["Desktop Chrome"],
        ...optionsOf(PEOPLE.projects.desktop, "Zeder"),
      },
    },
    {
      name: "phone",
      dependencies: ["administrator"],
      testMatch: [EVERY_PROJECT, "phone/**/*.spec.ts"],
      // Playwright's newest iPhone, the profile `playwright open --mobile` takes, in WebKit, the engine an iPhone's browsers
      // run (https://playwright.dev/docs/emulation).
      use: {
        ...devices["iPhone 17"],
        // Playwright starts Windows WebKit without accelerated compositing, under which a view transition crashes it.
        launchOptions: { ignoreDefaultArgs: ["--disable-accelerated-compositing"] },
        ...optionsOf(PEOPLE.projects.phone, "Tanne"),
      },
    },
    // Its cases wait for the scheduler's first pass themselves, so CI's desktop leg runs it beside `desktop`.
    {
      name: "first-pass",
      dependencies: ["administrator"],
      testMatch: "first-pass/**/*.spec.ts",
      use: devices["Desktop Chrome"],
    },
  ],
});
