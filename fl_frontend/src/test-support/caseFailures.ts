import { afterEach, expect, it } from "vitest";

/** A case `body` that must fail, and the case after it, which reads that failure for `named`. */
type FailsNaming = (name: string, named: RegExp, body: () => Promise<void> | void) => void;

/**
 * Records each case's failure through `onTestFailed`, which Vitest runs after every hook of the case and before `it.fails`
 * turns the failure into a pass, since a fault the network or the capture finds in its own hook fails the case only there.
 */
export function caseFailures(): { failsNaming: FailsNaming } {
  const failures = new Map<string, string>();
  afterEach(({ task, onTestFailed: failed }) => {
    failed(() => {
      failures.set(task.name, (task.result?.errors ?? []).map(({ message }) => String(message)).join("\n"));
    });
  });

  return {
    failsNaming: (name, named, body) => {
      it.fails(name, body);
      it(`${name}: the failure names it`, () => {
        expect(failures.get(name)).toMatch(named);
      });
    },
  };
}
