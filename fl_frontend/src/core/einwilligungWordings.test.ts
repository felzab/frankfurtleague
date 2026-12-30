import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { EINWILLIGUNG_WORDINGS } from "./einwilligungWordings";

/** Each label's words as they were when its label was minted. A changed wording is a new label with a digest of its own. */
const DIGESTS: Readonly<Record<string, string>> = {
  "2027-01-spieler-1": "054cb4208c466b8a74f6bad53fd870deebf5ba11ffb795557f7d04b499ffd12a",
  "2027-01-schiedsrichter-1": "3663ce6dfe427a8a620116e35a965c648d2c95a3f69f22f6181fcee90576df6a",
  "2027-01-kontakt-1": "84a47c78a29009fed488b750fc6456930c9e10413c73130f664c7bf0370b6514",
  "2026-12-whatsapp-2": "35c665204dca0491f946ad71546004760251bc583580003fc230e0159e2fbc11",
  "2026-11-media-1": "c662077965205756696bf0abef79e1e02a29400e1868f367daf9da723a6ec2e5",
  "2026-12-name-2": "77baf0983e4293f1bf9de4ca6bc8626218ced8f89fb12fae0af10d24cd586e1e",
  "2026-11-name-kader-1": "f46c89b901c5590e540102d13526d69f1d50b09f7a80721e610b4b4d7f7803d5",
};

// Keys sorted and a link's address left out, so neither a key moved inside an entry nor a moved route changes a digest,
// though a renamed key, hashed beside its words, does.
const canonical = (value: unknown): string =>
  JSON.stringify(value, (key, inner: unknown) =>
    key === "href"
      ? undefined
      : inner !== null && typeof inner === "object" && !Array.isArray(inner)
        ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
        : inner,
  );

const digest = (wording: unknown): string => createHash("sha256").update(canonical(wording), "utf8").digest("hex");

describe("the consent wordings", () => {
  // Both directions: a new label fails until its digest is minted here, and a digest whose label is gone fails.
  it("keeps every label's words as its digest was minted over", () => {
    expect(Object.fromEntries(Object.entries(EINWILLIGUNG_WORDINGS).map(([label, wording]) => [label, digest(wording)]))).toEqual(DIGESTS);
  });
});
