import { assert, describe, expect, it } from "vitest";

import type { FLBewerbungLinkData } from "./generated/client/types";

const { buildBewerbungConfirmationEmail } = await import("./bewerbungEmail");
const { renderMail } = await import("./emailShell");

/** The origin the local stack serves from, which `docker-compose.local.yml` sets `AUTH_URL` to. */
const ORIGIN = "http://localhost:3000";

const LINK: FLBewerbungLinkData = {
  kind: "bewerbung_confirmation",
  saison_id: "2627",
  seats: ["trainer"],
  deadline: "2026-09-18",
};

describe("the confirmation link's mail", () => {
  /* A link built on the published origin sends a reader of the local stack into production. */
  it("builds the link on the origin it is handed, the token in it and nowhere else", () => {
    const { html, text } = renderMail(buildBewerbungConfirmationEmail(LINK, { origin: ORIGIN, token: "example-one" }));

    assert.ok(text.includes(`${ORIGIN}/confirm/kontakt?token=example-one`), "the link is built on another origin");
    // However often the shell prints the link, the token stands inside it each time and nowhere else.
    expect(html.split("example-one").length, "the token stands somewhere besides its link").toBe(html.split("?token=example-one").length);
  });
});
