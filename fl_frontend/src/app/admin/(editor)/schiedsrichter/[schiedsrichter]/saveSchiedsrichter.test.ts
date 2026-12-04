import { describe, expect, it } from "vitest";

import { ADMIN_EMAIL } from "@/test-support/authDoubles";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

import type { FLPatchSchiedsrichterResponse, FLSchiedsrichterSingleResponse } from "@/core/generated/client/types";

const SCHIEDSRICHTER_ID = "64b000000000000000000002";

const ENDPOINT = `/schiedsrichter/${SCHIEDSRICHTER_ID}`;

/** The referee read again at a count newer than the editor's: someone saved since. */
const STORED = {
  schiedsrichter: {
    id: SCHIEDSRICHTER_ID,
    name: "Erika Muster",
    schule: "Goethe-Gymnasium",
    kontakt: { email: "erika@example.net", phone: "069 90009123" },
    default_payment: 25,
    version: 9,
  },
} as FLSchiedsrichterSingleResponse;

const EDITOR_VERSION = 8;

const WRITTEN: FLPatchSchiedsrichterResponse = { version: 11, confirmation: null };

const backend = serveBackend(({ method, path }) => {
  if (path !== ENDPOINT) return undefined;
  if (method === "GET") return STORED;
  if (method === "PATCH") return WRITTEN;
  return undefined;
});
signedInRequest();

const { saveSchiedsrichter } = await import("./saveSchiedsrichter");

describe("a referee's save", () => {
  // The write replaces the record whole: a field left alone sent as anything but stored erases it, and the save still
  // answers „Gespeichert“. The stored count in the editor's place would write over someone else's save.
  it("sends what it changes with the rest as stored, on the count the editor read", async () => {
    const answer = await saveSchiedsrichter({
      id: SCHIEDSRICHTER_ID,
      version: EDITOR_VERSION,
      changes: { name: "Erika Neu" },
      holder: ADMIN_EMAIL,
    });

    expect(backend.sent.map(({ method, path, body }) => ({ method, path, body }))).toStrictEqual([
      { method: "GET", path: ENDPOINT, body: undefined },
      {
        method: "PATCH",
        path: ENDPOINT,
        body: {
          name: "Erika Neu",
          schule: "Goethe-Gymnasium",
          kontakt: { email: "erika@example.net", phone: "069 90009123" },
          default_payment: 25,
          version: EDITOR_VERSION,
        },
      },
    ]);
    expect(answer).toStrictEqual({ ok: true, value: WRITTEN.version });
  });
});
