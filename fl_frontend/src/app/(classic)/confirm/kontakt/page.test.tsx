// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { HeldForm } from "@/kit/HeldForm";
import { TO_HOME } from "@/kit/StatusCard";
import { serveBackend } from "@/test-support/backend";
import { renderUnderNext } from "@/test-support/nextContexts";
import { arriveWith, doubleNextRequest } from "@/test-support/nextRequest";

import type {
  FLBewerbungEinwilligungViewAnswered,
  FLBewerbungEinwilligungViewSaisonPast,
  FLBewerbungEinwilligungViewValid,
} from "@/core/generated/client/types";
import type { MailedState } from "@/kit/MailedPage";
import type { ReactElement } from "react";

type View = FLBewerbungEinwilligungViewAnswered | FLBewerbungEinwilligungViewSaisonPast | FLBewerbungEinwilligungViewValid;

let view: View | undefined;

const carriesToken = (body: unknown) => typeof body === "object" && body !== null && "token" in body && body.token === "tok";

serveBackend(({ method, path, body }) =>
  method === "POST" && path === "/bewerbungen/confirmation/view" && carriesToken(body) ? view : undefined,
);
// The read takes the edge's trace off `next/headers`, which answers only inside Next's request.
doubleNextRequest();

const { objectKontakt } = await import("./answerKontakt");
const { END } = await import("../ends");
const { default: KontaktConfirmationPage } = await import("./page");
const { default: KontaktDonePage } = await import("./done/page");
const { default: SchiedsrichterDonePage } = await import("../schiedsrichter/done/page");
const { default: SpielerDonePage } = await import("../spieler/done/page");
const { default: AddressDonePage } = await import("../address/done/page");

const DAY = "2026-11-04";

async function stateFor(served: View): Promise<MailedState> {
  view = served;
  // The link as the proxy left it: its token in the page's cookie.
  arriveWith({ cookie: "mailed_link=tok" });
  const page = KontaktConfirmationPage() as ReactElement<{ page: Promise<MailedState> }>;
  return page.props.page;
}

// The harm: a link opened again offers no press, so the end it shows is the only account of what the person did, and an
// objection shown as a confirmation, or the reverse, misleads in silence.
describe("a contact's link, opened again", () => {
  it("says the seat was confirmed, and when, leading to the person's entries", async () => {
    expect(await stateFor({ state: "confirmed", answered_at: DAY })).toMatchObject({
      state: "end",
      tone: "info",
      title: COPY.shared.end.doneOn(END.confirmed.title, DAY),
      next: { label: COPY.shared.end.toAccount, href: ROUTES.accountEntries.path() },
    });
  });

  it("says the seat was objected to, and when, on the declined tint, leading home", async () => {
    expect(await stateFor({ state: "declined", answered_at: DAY })).toMatchObject({
      state: "end",
      tone: "danger",
      title: COPY.shared.end.doneOn(END.objected.title, DAY),
      next: TO_HOME,
    });
  });
});

// The harm: a closed row's page reaches a review only through a seeded past season, and its press sent as the question's
// main act would post a confirmation the write refuses, leaving the person no way to object.
describe("a closed row's link", () => {
  it("offers the objection alone", async () => {
    const closed = {
      state: "saison_past",
      record: "saison",
      row: "saison_past",
      saison_id: "2027",
      schule: "Goethe-Gymnasium",
      name: "Ada Ansprech",
      seat: "ansprechperson",
      also_seat: null,
    } as const;
    expect(await stateFor(closed)).toMatchObject({
      state: "question",
      run: objectKontakt,
      acts: { refusal: { verb: "oppose" } },
    });
  });
});

// The harm: a person too young reads their own date as mistyped and types a false year that the form takes.
describe("the birthdate box of a confirmation", () => {
  it("says the age floor of a date under it, and draws no calendar beside the date", async () => {
    const state = await stateFor({
      state: "valid",
      record: "bewerbung",
      saison_id: "2027",
      schule: "Goethe-Gymnasium",
      name: "Ada Ansprech",
      seat: "ansprechperson",
      also_seat: null,
      deadline: DAY,
      minimum_age: 16,
      maximum_age: 99,
    });
    if (state.state !== "question") throw new Error("no question drawn");
    const { container } = renderUnderNext(
      <HeldForm
        fieldErrors={undefined}
        rules={{}}
        isBusy={false}
        onSend={() => undefined}>
        {state.children}
        <button type="submit">{COPY.shared.verb.save}</button>
      </HeldForm>,
    );

    await userEvent.click(screen.getAllByRole("spinbutton")[0] as HTMLElement);
    await userEvent.keyboard("01012025");
    // The form's one button: a calendar would draw its own.
    await userEvent.click(screen.getByRole("button"));
    expect(container.querySelector("[data-invalid] [data-kit-message]")?.textContent).toBe(COPY.shared.ageFloor(16));
  });
});

// The harm: the form that held the focus goes with the page its answer left, so a person on the keyboard alone runs past
// the card's one button into the foot of the page. Each done page picks its frame itself.
describe("the done page an answer leads to", () => {
  it.each([
    ["a contact's", KontaktDonePage, {}],
    ["a referee's", SchiedsrichterDonePage, {}],
    ["a pupil's", SpielerDonePage, {}],
    ["an address change's", AddressDonePage, { end: "new" }],
  ] as const)("takes the focus to its title, %s", async (_, DonePage, query) => {
    renderUnderNext(await DonePage({ params: Promise.resolve({}), searchParams: Promise.resolve(query) }));

    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });
});
