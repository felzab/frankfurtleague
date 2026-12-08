// @vitest-environment jsdom
import { Suspense } from "react";

import { act, screen } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { serveBackend } from "@/test-support/backend";
import { renderUnderNext } from "@/test-support/nextContexts";
import { doubleNextRequest } from "@/test-support/nextRequest";

import type { FLSaisonFrameResponse } from "@/core/generated/client/types";
import type { NextContexts } from "@/test-support/nextContexts";

const address = vi.hoisted(() => ({ saison: "2027" }));
const atAddress = (): NextContexts => ({ pathname: `/saisons/${address.saison}`, params: { saison: address.saison } });
// Typed whole, so a field the frame stops serving fails the compile rather than standing in the fixture.
const FRAME = {
  saisons: [
    { id: "2027", start_date: "2026-09-01", end_date: "2027-06-30", status: "active" },
    { id: "2026", start_date: "2025-09-01", end_date: "2026-06-30", status: "past" },
  ],
  active_saison_id: "2027",
} satisfies FLSaisonFrameResponse;

/** A league before its first activation, which has a season to show and none the site is on. */
const PLANNED = {
  saisons: [{ id: "2027", start_date: "2026-09-01", end_date: "2027-06-30", status: "future" }],
  active_saison_id: null,
} satisfies FLSaisonFrameResponse;
let frame: FLSaisonFrameResponse = FRAME;

serveBackend(({ method, path }) => (method === "GET" && path === "/saisons/frame" ? frame : undefined));
doubleNextRequest();

const { default: SaisonsLayout } = await import("./layout");

/** Where the frame's menus lead for „Tabelle“. */
async function tabelleLinks() {
  // Called once, as the server calls it, since drawn as a component each retry by the browser's React would begin its
  // read anew, and a read answered over the network would never settle.
  const layout = SaisonsLayout({ children: <p>Seite</p> });
  await act(async () => renderUnderNext(<Suspense>{layout}</Suspense>, atAddress));
  return (await screen.findAllByRole("link", { name: COPY.page.tabelle })).map((link) => link.getAttribute("href"));
}

describe("the public season pages' frame", () => {
  // The not-found page stands inside this frame, so a menu following an unknown season would lead every entry to a 404.
  it("keeps its menus on the site's season where the address names one the frame does not hold", async () => {
    address.saison = "1999";
    onTestFinished(() => {
      address.saison = "2027";
    });
    expect(await tabelleLinks()).toContain("/saisons/2027/tabelle");
  });

  // Without a season the frame drops every entry and the season button, leaving the page no way to its siblings.
  it("keeps its menus on the planned season while none is active", async () => {
    frame = PLANNED;
    onTestFinished(() => {
      frame = FRAME;
    });
    expect(await tabelleLinks()).toContain("/saisons/2027/tabelle");
  });
});
