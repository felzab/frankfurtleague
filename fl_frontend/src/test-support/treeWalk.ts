import { readdirSync } from "node:fs";
import path from "node:path";

/**
 * Every file under `root` whose name `accepts` takes, absolute, recursively.
 *
 * `floor` is positional and undefaulted so no sweep can exist without naming one;
 * a default would be a floor nobody chose.
 */
export function filesUnder(root: string, accepts: (name: string) => boolean, floor: number): string[] {
  const found = readdirSync(root, { recursive: true, withFileTypes: true })
    // A name, never the path: a predicate handed a path can read the file, and a population filtered
    // on the property its own sweep asserts can never fail.
    .filter((entry) => entry.isFile() && accepts(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name));
  if (found.length < floor) {
    throw new Error(`${root} yielded ${String(found.length)} files, under this sweep's floor of ${String(floor)}`);
  }

  return found;
}
