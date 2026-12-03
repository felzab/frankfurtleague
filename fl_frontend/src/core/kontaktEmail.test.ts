import { describe, expect, it } from "vitest";

import { COPY } from "./copy/shared";
import { mailedLinkTo, ROUTES } from "./routes";

import type { FLKontaktLinkData } from "./generated/client/types";

const { mailFor } = await import("./mailKinds");
const { renderMail } = await import("./emailShell");
const { SERVER_COPY } = await import("./serverCopy");

const ORIGIN = "http://localhost:3000";

/** One person's link as a seat's write owes it. */
const data = (seats: FLKontaktLinkData["seats"] = ["ansprechperson"]) =>
  ({ kind: "kontakt_confirmation", saison_id: "2627", schule: "Lessing-Kolleg", seats, deadline: "2026-10-17" }) as const;

const rendered = (facts: ReturnType<typeof data>) => {
  const mail = mailFor("kontakt_confirmation", facts, {
    token: "example-one",
    secret: null,
    origin: ORIGIN,
    to: "kontakt@lessing-kolleg.example.org",
  });
  if (mail === undefined) throw new Error("the kind has no builder");

  return { mail, text: renderMail(mail).text };
};

describe("a season row's contact link", () => {
  it("asks a person seated on an open row to confirm, through its own token on the serving origin", () => {
    const { mail, text } = rendered(data());

    expect(text).toContain(SERVER_COPY.mail.bewerbung.confirmOrOppose);
    expect(mail.button).toStrictEqual({
      label: COPY.page.entryConfirmation,
      href: mailedLinkTo(ORIGIN, ROUTES.kontaktConfirmation, "example-one"),
    });
  });
});
