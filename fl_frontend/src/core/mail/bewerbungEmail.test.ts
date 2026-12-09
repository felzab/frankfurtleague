import { assert, describe, expect, it } from "vitest";

import { COPY } from "../copy/shared";
import { buildBewerbungConfirmationEmail, buildBewerbungZusageEmail } from "./bewerbungEmail";
import { renderMail } from "./emailShell";

import type { FLBewerbungLinkData, FLBewerbungZusageData } from "../generated/client/types";

/** The origin the local stack serves from, its `AUTH_URL`. */
const ORIGIN = "http://localhost:3000";

const LINK: FLBewerbungLinkData = {
  kind: "bewerbung_confirmation",
  saison_id: "2627",
  name: "Ada Ansprech",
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

const ZUSAGE: FLBewerbungZusageData = {
  kind: "bewerbung_zusage",
  team: "Adler",
  shorthand: "ADX",
  saison_id: "2627",
  saison_starts_on: "2026-09-05",
  seats: ["trainer"],
  gruppe: "A",
  trikot_farbe: "blau",
  note: null,
};

describe("the acceptance's mail", () => {
  /* Only a school reads this mail, so a lost note or a joined line shows to nobody here. */
  it("ends its facts on the note, its line breaks kept", () => {
    const { html, text } = renderMail(buildBewerbungZusageEmail({ ...ZUSAGE, note: "Erste Zeile\nZweite Zeile" }, { origin: ORIGIN }));

    expect(text).toContain(`${COPY.team.seatsHeld(["trainer"])}\n${COPY.shared.note}: Erste Zeile\n  Zweite Zeile\n\n`);
    expect(html).toContain("Erste Zeile<br />Zweite Zeile");
  });

  /* „Anpfiff“ names the season's opening match on the landing, which may fall after the season's first day. */
  it("labels the season's first day „Beginn“, the season editor's word for it", () => {
    const { text } = renderMail(buildBewerbungZusageEmail(ZUSAGE, { origin: ORIGIN }));

    expect(text).toContain("Beginn: 5. September 2026\n");
  });
});
