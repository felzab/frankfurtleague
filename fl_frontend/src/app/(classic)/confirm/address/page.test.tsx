import { describe, expect, it } from "vitest";

import { ACCOUNT_COPY } from "@/core/copy/account";
import { COPY } from "@/core/copy/shared";
import { SERVER_COPY } from "@/core/serverCopy";
import { serveBackend } from "@/test-support/backend";
import { arriveWith, doubleNextRequest } from "@/test-support/nextRequest";

import type { FLAddressChangeViewEnded, FLAddressChangeViewNew, FLAddressChangeViewPrevious } from "@/core/generated/client/types";
import type { MailedState } from "@/kit/MailedPage";
import type { ReactElement } from "react";

type View = FLAddressChangeViewNew | FLAddressChangeViewPrevious | FLAddressChangeViewEnded;

let view: View | undefined;

const carriesToken = (body: unknown) => typeof body === "object" && body !== null && "token" in body && body.token === "tok";

serveBackend(({ method, path, body }) =>
  method === "POST" && path === "/address_change/confirmation/view" && carriesToken(body) && view !== undefined ? view : undefined,
);
// The read takes the edge's trace off `next/headers`, which answers only inside Next's request.
doubleNextRequest();

const { default: AddressChangeConfirmationPage } = await import("./page");

const WORDS = SERVER_COPY.addressChange;
const DAY = "2026-11-04";

async function stateFor(served: View): Promise<MailedState> {
  view = served;
  // The link as the proxy left it: its token in the page's cookie.
  arriveWith({ cookie: "mailed_link=tok" });
  const page = AddressChangeConfirmationPage() as ReactElement<{ page: Promise<MailedState> }>;
  return page.props.page;
}

// A link opened again after its answer offers no press the backend could refuse, so the end it shows is the only
// account of what happened: a change that took effect shown as a dead link misleads in silence.
describe("the new mailbox's link, opened again", () => {
  const ended = { side: "new", state: "ended", ended_on: DAY, confirmed_on: null } as const;

  it("names the wait's day until the change took effect, and the day it was confirmed on after", async () => {
    const CONFIRMED = "2026-10-28";

    expect(
      await stateFor({
        side: "new",
        state: "confirmed",
        confirmed_on: CONFIRMED,
        effective_from: "2026-11-04T10:00:00Z",
        email: "neu@example.org",
      }),
    ).toMatchObject({ state: "end", title: WORDS.new.confirmedFrom(DAY) });
    // `ended_on` is the effect's day, a wait after the answer: the page would state a day nobody confirmed on.
    expect(await stateFor({ ...ended, kind: "effective", confirmed_on: CONFIRMED })).toMatchObject({
      state: "end",
      title: COPY.shared.end.doneOn(WORDS.new.confirmed, CONFIRMED),
    });
  });

  it("names a decline and its day, and calls every other end void", async () => {
    expect(await stateFor({ ...ended, kind: "declined" })).toMatchObject({
      title: COPY.shared.end.doneOn(WORDS.declined, DAY),
      tone: "danger",
    });
    expect(await stateFor({ ...ended, kind: "expired" })).toMatchObject({ state: "end", title: COPY.template.linkInvalid });
  });
});

// The stop is the old address's one defence; shown as a dead link, nothing fails and the change goes through.
describe("the address on file's link", () => {
  const open = { side: "previous", state: "open", email: "l***@example.org" } as const;

  it("stops the change before the new mailbox confirmed", async () => {
    expect(await stateFor({ ...open, effective_from: null })).toMatchObject({
      state: "question",
      title: ACCOUNT_COPY.address.stop,
      acts: { primary: ACCOUNT_COPY.address.stop },
    });
  });

  it("stops it while its wait runs, and says from when it holds", async () => {
    const state = await stateFor({ ...open, effective_from: "2026-11-05T10:00:00Z" });

    expect(state).toMatchObject({ state: "question", title: ACCOUNT_COPY.address.stop });
    expect(state.state === "question" ? state.facts?.map(({ label }) => label) : []).toStrictEqual([
      COPY.shared.addressChange.new,
      COPY.shared.facts.effectiveFrom,
    ]);
  });

  it("says a stop was made, and when, once opened again", async () => {
    expect(await stateFor({ side: "previous", state: "ended", kind: "stopped", ended_on: DAY, confirmed_on: null })).toMatchObject({
      title: COPY.shared.end.doneOn(WORDS.previous.stopped, DAY),
      tone: "danger",
    });
  });
});
