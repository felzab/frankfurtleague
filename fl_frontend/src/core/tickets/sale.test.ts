import { expect, it } from "vitest";

import { saleOf } from "./sale";

const SPIEL = "64b0000000000000000000a1";
const eventOf = (number: string, state: string, opens_at?: string) => ({
  number,
  state,
  link: `https://tickets.example.org/events/${number}`,
  ...(opens_at === undefined ? {} : { opens_at }),
});

it.each([
  ["open", undefined, { kind: "open", link: `https://tickets.example.org/events/${SPIEL}` }],
  ["opens_at", "2099-03-20T17:00:00Z", { kind: "opens", at: new Date("2099-03-20T17:00:00Z") }],
  // The list is minutes old where the sale has opened since.
  ["opens_at", "2020-03-20T17:00:00Z", { kind: "open", link: `https://tickets.example.org/events/${SPIEL}` }],
  ["sold_out", undefined, { kind: "sold_out" }],
  ["ended", undefined, null],
  ["cancelled", undefined, null],
  ["not_ready", undefined, null],
  ["date_to_follow", undefined, null],
  ["place_to_follow", undefined, null],
])("reads the state %s", (state, opensAt, sale) => {
  expect(saleOf([eventOf(SPIEL, state, opensAt)], SPIEL)).toStrictEqual(sale);
});

// The harm: a page leading to the cancelled event of a match that takes place after all, or to another match's.
it("takes the match's latest number, and no other match's", () => {
  const events = [eventOf(`${SPIEL}-2`, "open"), eventOf(SPIEL, "cancelled"), eventOf("64b0000000000000000000a2", "sold_out")];
  expect(saleOf(events, SPIEL)).toStrictEqual({ kind: "open", link: `https://tickets.example.org/events/${SPIEL}-2` });
});
