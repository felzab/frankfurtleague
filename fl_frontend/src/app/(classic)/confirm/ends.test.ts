import { describe, expect, it } from "vitest";

import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";

import { END, entryDoneAt, entryEndOf, registrierungEndOf } from "./ends";

/** The query the done page is handed for `address`, as Next hands it. */
const queryOf = (address: string) => Promise.resolve(Object.fromEntries(new URL(address, "http://localhost:3000").searchParams));

// An entry's done page answers any query its parser refuses as not found, so an address an answer leads to that the
// parser does not take shows a person whose answer was written Next's not-found page. The parser reads the query alone,
// so the contact's and the referee's done pages draw alike.
describe("an entry's done page", () => {
  it.each(["confirmed", "objected"] as const)("draws the %s end", async (kind) => {
    expect(await entryEndOf(queryOf(entryDoneAt(ROUTES.kontaktConfirmationDone.path(), kind)))).toBe(END[kind]);
  });
});

// The harm: a confirmation pressed in a second tab with other choices than the first is answered as confirmed, while the
// choices it carried are dropped, so the person believes a consent stands given or withdrawn that does not.
describe("a done page reached by a confirmation already standing", () => {
  it.each([
    ["a contact's", entryEndOf, ROUTES.kontaktConfirmationDone, SERVER_COPY.entryConfirmation.confirmed],
    ["a pupil's", registrierungEndOf, ROUTES.registrierungConfirmationDone, SERVER_COPY.registrierungConfirmation.confirmed],
  ] as const)("says on %s card that the earlier choices stand", async (_, endOf, done, title) => {
    expect(await endOf(queryOf(entryDoneAt(done.path(), "kept")))).toMatchObject({
      title,
      sentence: SERVER_COPY.entryConfirmation.choicesKept,
    });
  });
});
