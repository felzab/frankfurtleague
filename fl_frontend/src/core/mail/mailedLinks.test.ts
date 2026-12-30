import path from "node:path";

import { describe, expect, it } from "vitest";

import { ROUTES } from "@/core/routes";
import { filesUnder } from "@/test-support/treeWalk";

import type { DataPerKind } from "./mailKinds";

const { mailFor } = await import("./mailKinds");
const { MAIL_SAMPLES } = await import("./samples");

const APP = path.resolve(import.meta.dirname, "..", "..", "app");

const ORIGIN = "http://localhost:3000";

/** Made up, and spelled so no other part of a mail can hold it by chance. */
const TOKEN = "example-mailed-link-token";

type OutboxKind = keyof DataPerKind;

const KINDS = Object.keys(MAIL_SAMPLES) as OutboxKind[];

/** Every address in `value`, a mail's button, its passed-on block and its runs alike, that carries the made-up token. */
function tokenLinksIn(value: unknown): string[] {
  if (typeof value === "string") return value.startsWith(ORIGIN) && value.includes(TOKEN) ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(tokenLinksIn);
  if (value !== null && typeof value === "object") return Object.values(value).flatMap(tokenLinksIn);
  return [];
}

function tokenLinksOf<A extends OutboxKind>(kind: A): string[] {
  return MAIL_SAMPLES[kind].cases.flatMap(({ data }) => tokenLinksIn(mailFor(kind, data, { token: TOKEN, secret: TOKEN, origin: ORIGIN })));
}

/**
 * A route group's `(…)` and a parallel slot's `@…` are no segment, an interception's `(.)` prefix leaves its segment, and
 * a dynamic `[…]` is kept as written.
 */
const segmentsOf = (file: string): string[] =>
  path
    .relative(APP, path.dirname(file))
    .split(path.sep)
    .filter((folder) => folder !== "" && !/^\(.*\)$/.test(folder) && !folder.startsWith("@"))
    .map((folder) => folder.replace(/^(\(\.{1,3}\))+/, ""));

const PAGES = new Set(filesUnder(APP, (name) => name === "page.tsx", 20).map((file) => `/${segmentsOf(file).join("/")}`));

describe("a mailed link's token", () => {
  // The edge logs a request's path and never its query, so a token spelled into the path writes every live token of its
  // kind, a minor's included, into the log; a link no page answers is a dead mail, and Next's typed routes are off.
  it.each(KINDS)("rides in the query of a page's address, never in the path the edge logs, in a %s mail", (kind) => {
    for (const link of tokenLinksOf(kind)) {
      const { pathname, searchParams } = new URL(link);
      expect(pathname.includes(TOKEN), `the link ${link} carries the token in its path`).toBe(false);
      expect([...searchParams.values()].includes(TOKEN), `the link ${link} carries the token outside its query`).toBe(true);
      expect(PAGES.has(pathname), `no page answers at ${pathname}`).toBe(true);
    }
  });

  // The case above passes on nothing where the walk finds no link, as it would over addresses held as a URL object.
  it("is carried by the mails that lead a person to a page", () => {
    expect(KINDS.filter((kind) => tokenLinksOf(kind).length > 0).length).toBeGreaterThan(0);
  });
});

describe("the first mail a person gets", () => {
  // The harm: the reader learns nowhere that their guide exists, and no screen shows the link missing.
  it.each([
    ["kontakt_confirmation", "guideKontakt"],
    ["bewerbung_confirmation", "guideKontakt"],
    ["invitation", "guideKontakt"],
    ["registrierung_confirmation", "guideSpieler"],
    ["schiedsrichter_confirmation", "guideSchiedsrichter"],
  ] as const)("links the reader's guide in a %s mail", (kind, guide) => {
    for (const { data } of MAIL_SAMPLES[kind].cases) {
      expect(JSON.stringify(mailFor(kind, data, { token: TOKEN, secret: TOKEN, origin: ORIGIN }))).toContain(
        `${ORIGIN}${ROUTES[guide].path()}`,
      );
    }
  });
});
