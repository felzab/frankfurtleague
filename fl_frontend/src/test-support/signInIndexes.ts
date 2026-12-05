import { assert, beforeAll } from "vitest";

import type * as authIndexes from "@/core/authIndexes";
import type { StartedMongoDBContainer } from "@testcontainers/mongodb";

/**
 * Production's unique indexes, built once per file by the shell inside `mongod`, which waits each build out, rather than
 * by the file's client, whose three-second bounds a loaded build outlasts and whose builder then retries out of any hook's sight.
 */
export function signInIndexesForTheFile(
  { AUTH_INDEXES, MONGO_DB_NAME }: Pick<typeof authIndexes, "AUTH_INDEXES" | "MONGO_DB_NAME">,
  mongod: StartedMongoDBContainer,
): void {
  beforeAll(async () => {
    const store = `db.getSiblingDB(${JSON.stringify(MONGO_DB_NAME)})`;
    const script = AUTH_INDEXES.map(
      ({ collection, key, options }) =>
        `${store}.getCollection(${JSON.stringify(collection)}).createIndex(${JSON.stringify(key)}, ${JSON.stringify(options)});`,
    ).join("\n");
    const { exitCode, output } = await mongod.exec(["mongosh", "--quiet", "--eval", script]);
    assert.strictEqual(exitCode, 0, `the sign-in store's indexes were not built: ${output}`);
  });
}
