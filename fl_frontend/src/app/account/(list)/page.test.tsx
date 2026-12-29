// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { serveBackend } from "@/test-support/backend";
import { underNext } from "@/test-support/nextContexts";
import { drawnOnServer } from "@/test-support/server";
import { signedInRequest } from "@/test-support/session";

import type { FLAccountEinwilligungenResponse } from "@/core/generated/client/types";

/** How many seats of the person's one application have confirmed, their own among them. */
let seatsConfirmed = 0;

const held = (): FLAccountEinwilligungenResponse => ({
  spieler: null,
  schiedsrichter: [],
  seats: [],
  registrierungen: [],
  bewerbungen: [
    {
      bewerbung_id: "6890a1b2c3d4e5f607190001",
      saison_id: "2027",
      seats_confirmed: seatsConfirmed,
      seats_asked: 3,
      seats: ["ansprechperson"],
      persons: [{ seat: "ansprechperson", first_name: "Pia", last_name: "Probe", phone: "069 90009000", birth_date: "2009-03-14" }],
      scope: "kontakt_data",
      media: false,
      evidence_state: { scope: null, media: null },
    },
  ],
});

serveBackend(({ method, path }) => (method === "GET" && path === "/account/einwilligungen" ? held() : undefined));
signedInRequest({ email: "pia@example.org" });

const { default: AccountListPage } = await import("./page");

const { noRole } = SERVER_COPY.area;

// The harm: a person told that the league decides waits for it, while the application lapses undecided because another
// contact person never opened their mail.
describe("Konto's callout for a person waiting on an application", () => {
  it.each([
    [2, noRole.seatsUnconfirmed],
    [3, noRole.bewerbung],
  ])("at %i confirmed seats of three says whom the application waits on", async (confirmed, sentence) => {
    seatsConfirmed = confirmed;

    const page = await drawnOnServer(underNext(<AccountListPage />, { pathname: ROUTES.account.path() }));
    const said = [noRole.seatsUnconfirmed, noRole.bewerbung].filter((line) => page.textContent.includes(line));
    expect(said).toStrictEqual([sentence]);
  });
});
