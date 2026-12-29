import { describe, expect, it } from "vitest";

import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";

import { confirmedAt, DECLINED_AT, endOfDone, STOPPED_AT } from "./ends";

const WORDS = SERVER_COPY.addressChange;

const queryOf = (address: string) => Promise.resolve(Object.fromEntries(new URL(address, "http://localhost:3000").searchParams));

const ADDRESSES = [
  { address: DECLINED_AT, title: WORDS.declined },
  // Late in the evening in UTC, the next morning in Frankfurt: the day the address names is the league's.
  { address: confirmedAt("2027-03-01T23:30:00Z"), title: WORDS.new.confirmedFrom("2027-03-02") },
  { address: STOPPED_AT, title: WORDS.previous.stopped },
];

// The done page answers any query its parser refuses as not found, so an address an answer leads to that the parser
// does not take shows a person whose answer was written Next's not-found page, on ends no journey reaches.
describe("the address change's done page", () => {
  it.each(ADDRESSES)("draws the end $address leads to", async ({ address, title }) => {
    expect(new URL(address, "http://localhost:3000").pathname).toBe(ROUTES.addressChangeDone.path());
    expect((await endOfDone(queryOf(address))).title).toStrictEqual(title);
  });
});
