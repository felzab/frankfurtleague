// @vitest-environment jsdom
import { Suspense } from "react";

import { act, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { serveBackend } from "@/test-support/backend";
import { renderUnderNext } from "@/test-support/nextContexts";
import { signedInRequest } from "@/test-support/session";
import { seat } from "@/test-support/subjectFixtures";

// No answer of its own: the frame reads nothing beyond the session's lookup, so any other request fails the case.
serveBackend();
signedInRequest({ email: "pia@example.org", records: { seats: [seat()] } });
const { default: AccountLayout } = await import("./layout");

/**
 * Called once, as the server renders a layout once: drawn as a component, each retry would begin its reads anew, and a
 * read answered over the network would never settle before the next retry.
 */
async function renderFor(pathname: string) {
  const frame = AccountLayout({ children: <p>Seite</p> });
  await act(async () => renderUnderNext(<Suspense>{frame}</Suspense>, { pathname, params: {} }));
  // The frame holds no boundary of its own, so its page shows once every read it waits on is answered.
  await screen.findByText("Seite");
}

const backs = () => screen.queryAllByRole("link", { name: COPY.shared.back }).map((link) => link.getAttribute("href"));
const logos = () => screen.queryAllByRole("link", { name: COPY.brand.name }).map((link) => link.getAttribute("href"));

// The Übersicht sends a person holding no Funktion to Konto, so „Zurück“ there leads straight back to the page it
// stands on: a control that renders, takes a press and goes nowhere.
describe("the head of Konto's rail and the phone's band", () => {
  it("lead a person holding a Funktion from the list of its pages back to the Übersicht", async () => {
    await renderFor(ROUTES.account.path());

    const team = ROUTES.teamOverview.path(seat().team_id, seat().saison_id);
    expect(backs()).toEqual([team, team]);
    expect(logos()).toEqual([]);
  });

  // One frame stands over the list and its pages, so the band reads which it stands over from the address.
  it("lead from one of its pages, the band to the list and the rail's head to the Übersicht", async () => {
    await renderFor(ROUTES.accountSecurity.path());

    expect(backs()).toEqual([ROUTES.teamOverview.path(seat().team_id, seat().saison_id), ROUTES.account.path()]);
    expect(logos()).toEqual([]);
  });
});
