import { defineConfig } from "vitest/config";

import { TEST_ENVIRONMENT } from "./src/test-support/testEnvironment.mts";

export default defineConfig({
  // Vite 8 reads tsconfig's `@/*` paths itself, and its `"jsx": "react-jsx"` too, so neither
  // vite-tsconfig-paths nor @vitejs/plugin-react is needed.
  resolve: { tsconfigPaths: true },
  test: {
    // The settings the tests run under, each name overriding the shell's value.
    env: { ...TEST_ENVIRONMENT },
    // Writes the secret files `SECRETS_DIR` names, once for the run, before any worker starts
    // (https://vitest.dev/config/globalsetup).
    globalSetup: ["src/test-support/testEnvironment.mts"],
    setupFiles: ["src/test-support/setup.ts", "src/test-support/dom.ts"],
    // Every global a case stubs is restored before the next case runs (https://vitest.dev/config/unstubglobals).
    unstubGlobals: true,
    // Node by default: most suites test server code. A file rendering into a document opts in with
    // `// @vitest-environment jsdom` (https://vitest.dev/guide/environment).
    environment: "node",
    environmentOptions: {
      // An address a page can read and rewrite, and a `requestAnimationFrame`, which react-aria's
      // focus scope calls as a dialog unmounts.
      jsdom: { url: "http://localhost/", pretendToBeVisual: true },
    },
    // A db project's name opens with `db`, the prefix the test scripts select each tier by, and each project inherits
    // the options above (https://vitest.dev/guide/projects).
    projects: [
      {
        test: {
          name: "unit",
          include: ["src/**/*.test.{ts,tsx}", "eslint-rules/**/*.test.mjs"],
          exclude: ["src/**/*.db.test.ts"],
          // Past Vitest's five seconds, which a file's first case spends on the cold import of the modules it loads.
          testTimeout: 30_000,
          // Off Berlin's and UTC's clocks, so a formatter dropping its `timeZone` fails on every machine; worker threads
          // ignore it (https://vitest.dev/guide/common-errors#time-zone-does-not-change-in-worker-threads).
          env: { TZ: "America/New_York" },
        },
      },
      {
        test: {
          name: "db",
          include: ["src/**/*.db.test.ts"],
          // Sized for a run inside the whole gate, whose load stretches a case of a second alone towards 30 s, so one
          // that hangs still fails by name; the replica set's start, awaited at module level, is bounded apart.
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
    ],
  },
});
