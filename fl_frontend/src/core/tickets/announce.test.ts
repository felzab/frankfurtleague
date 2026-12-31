import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { configDouble } from "@/test-support/authDoubles";
import { networkFailure, serveBackend, serveHost } from "@/test-support/backend";
import { afterTasks, doubleNextRequest } from "@/test-support/nextRequest";

import type { FLSpielAnnouncement } from "../generated/client/types";

const SHOP = "https://tickets.example.org";

let key: string | undefined;
const CONFIG = configDouble({ RESTORE_HOLD: "off", STUBPUNCH_URL: SHOP }, { stubpunchKey: () => key });
const settings = CONFIG.frontend_config as { RESTORE_HOLD: string; STUBPUNCH_URL: string | undefined };
vi.doMock("@/core/config", () => CONFIG);
doubleNextRequest();

type Told = { title: string; start?: string; place?: object; performers?: string; cancelled: boolean };

/** The shop as docs of StubPunch describe it: each number one event for good, a cancelled one's number spent once its refunds started. */
const shop = {
  events: new Map<string, Told>(),
  refunded: new Set<string>(),
  unlisted: new Set<string>(),
  malformed: new Set<string>(),
  down: false,
  /** The call is carried out and its answer lost, as a cut connection leaves it. */
  answerLost: false,
};

const refused = (status: number, code: string) =>
  new Response(JSON.stringify({ code, faults: [] }), { status, headers: { "content-type": "application/problem+json" } });

const calls = serveHost(SHOP, ({ method, url, headers, body }) => {
  if (shop.down) return networkFailure();
  if (headers.get("authorization") !== `Bearer ${String(key)}`) return refused(401, "key_refused");
  if (method === "GET" && url.pathname === "/api/v1/events") {
    const events = [...shop.events].filter(([number]) => !shop.unlisted.has(number));
    return {
      events: events.map(([number, { cancelled }]) => ({ number, state: cancelled ? "cancelled" : "open", link: `${SHOP}/events/${number}` })),
    };
  }
  const number = url.pathname.split("/").at(-1) ?? "";
  const told = body as Told;
  if (shop.malformed.has(number)) return refused(422, "field_malformed");
  if (shop.refunded.has(number) && !told.cancelled) return refused(409, "refunds_started");
  shop.events.set(number, told);
  if (shop.answerLost) return networkFailure();
  return { number, state: told.cancelled ? "cancelled" : "open", link: `${SHOP}/events/${number}` };
});

/** Each number announced since the last look, in order. */
const announced = (): string[] =>
  calls.flatMap(({ method, url }) => (method === "PUT" ? [url.pathname.split("/").at(-1) ?? ""] : [])).slice(seen);
let seen = 0;
const look = (): string[] => {
  const numbers = announced();
  seen += numbers.length;
  return numbers;
};

const AHORN = "64b0000000000000000000a1";
const BIRKE = "64b0000000000000000000a2";

const spielOf = (id: string, fields: Partial<FLSpielAnnouncement> = {}): FLSpielAnnouncement => ({
  id,
  saison_id: "2027",
  spiel_nr: 35,
  saison_phase: "gruppenphase",
  for_third_place: false,
  team1: "Ahorn",
  team2: "Linde",
  start: "2099-04-17T16:00:00Z",
  spielort: {
    name: "Sportanlage Lindenhof",
    address: { street: "Am Lindenhof", house_number: "3", postcode: "12345", district: "", city: "Lindenhof" },
  },
  sonderereignis: null,
  ...fields,
});

let spiele: FLSpielAnnouncement[] = [];
const backend = serveBackend(({ method, path }) => (method === "GET" && path === "/spiele/announcements" ? { spiele } : undefined));

const { announceSoon, runTicketPass, TicketsNotCancelledError, undrawWithTickets } = await import("./announce");

/** What the action's hook leaves behind the response, run as the server runs it. */
const behindTheResponse = async () => {
  for (const task of afterTasks.splice(0)) await task();
};

beforeEach(() => {
  key = "fabricated-website-key";
  settings.STUBPUNCH_URL = SHOP;
  settings.RESTORE_HOLD = "off";
  seen = calls.filter(({ method }) => method === "PUT").length;
});

afterEach(() => {
  shop.events.clear();
  shop.refunded.clear();
  shop.unlisted.clear();
  shop.malformed.clear();
  shop.down = false;
  shop.answerLost = false;
});

describe("what the shop is told", () => {
  it("names a match, its two teams, its ground and its kick-off", async () => {
    spiele = [spielOf(AHORN)];
    await runTicketPass();

    expect(shop.events.get(AHORN)).toStrictEqual({
      event_type: "ligaspiel",
      title: "Ahorn vs. Linde",
      place: { name: "Sportanlage Lindenhof", street: "Am Lindenhof", house_number: "3", postcode: "12345", district: "", city: "Lindenhof" },
      start: "2099-04-17T16:00:00Z",
      performers: "Ahorn, Linde",
      cancelled: false,
    });
  });

  // The harm: the shop refuses the whole match, its cancellation too.
  it("names no house number for a ground that has a dash in its place", async () => {
    const address = { street: "Am Lindenhof", house_number: "-", postcode: "12345", district: "", city: "Lindenhof" };
    spiele = [spielOf(AHORN, { spielort: { name: "Sportanlage Lindenhof", address } })];
    await runTicketPass();
    expect(shop.events.get(AHORN)?.place).toMatchObject({ house_number: "" });
  });

  // The harm: a second name beside the first reads as another one, and every buyer may return their ticket.
  it("names nobody who appears until both sides stand, and leaves out a start and a ground not known", async () => {
    spiele = [spielOf(AHORN, { saison_phase: "halbfinale", team2: null, start: null, spielort: null })];
    await runTicketPass();
    expect(shop.events.get(AHORN)).toStrictEqual({ event_type: "ligaspiel", title: "Halbfinale, Spiel 35", cancelled: false });

    spiele = [spielOf(AHORN, { saison_phase: "halbfinale" })];
    await runTicketPass();
    expect(shop.events.get(AHORN)).toMatchObject({ title: "Halbfinale: Ahorn vs. Linde", performers: "Ahorn, Linde" });
  });

  // The harm: buyers of a match that never takes place keep a worthless ticket, or those of one played get their money back.
  it.each([
    ["ausgefallen", true],
    ["annulliert", true],
    ["nichtantreten_team1", true],
    ["nichtantreten_team2", true],
    ["abgebrochen", false],
    ["spielverlust_team1", false],
    ["spielverlust_team2", false],
  ] as const)("says of %s whether the match is called off: %s", async (sonderereignis, cancelled) => {
    spiele = [spielOf(AHORN)];
    await runTicketPass();
    spiele = [spielOf(AHORN, { sonderereignis })];
    await runTicketPass();

    expect(shop.events.get(AHORN)?.cancelled).toBe(cancelled);
  });
});

describe("which number a match goes by", () => {
  // The harm: a match called off and played after all would sell no ticket again, its number's money going back.
  it("takes the next number once the refunds of a cancelled one started, and keeps to it", async () => {
    spiele = [spielOf(AHORN)];
    await runTicketPass();
    shop.refunded.add(AHORN);
    look();

    await runTicketPass();
    expect(look()).toStrictEqual([AHORN, `${AHORN}-2`]);
    expect(shop.events.get(`${AHORN}-2`)?.cancelled).toBe(false);

    spiele = [spielOf(AHORN, { sonderereignis: "ausgefallen" })];
    await runTicketPass();
    expect(look()).toStrictEqual([`${AHORN}-2`]);
    expect(shop.events.get(`${AHORN}-2`)?.cancelled).toBe(true);
  });
});

describe("which matches are announced", () => {
  it("leaves out one behind it that took place", async () => {
    spiele = [spielOf(AHORN, { start: "2020-04-17T16:00:00Z" })];
    await runTicketPass();

    expect(look()).toStrictEqual([]);
  });

  // The harm: a match is called off after its day was taken away or moved on, and nobody's money goes back.
  it.each([
    ["behind it", "2020-04-17T16:00:00Z"],
    ["without a day", null],
    ["ahead", "2099-04-17T16:00:00Z"],
  ])("says of one %s that it is called off, though the shop lists it no more", async (_when, start) => {
    spiele = [spielOf(AHORN, { start, sonderereignis: "nichtantreten_team1" })];
    shop.unlisted.add(AHORN);
    await runTicketPass();

    expect(shop.events.get(AHORN)?.cancelled).toBe(true);
  });

  it("goes on past a match the shop refuses, and reports it", async () => {
    spiele = [spielOf(AHORN), spielOf(BIRKE)];
    shop.malformed.add(AHORN);
    const { error } = await runTicketPass();

    expect(look()).toStrictEqual([AHORN, BIRKE]);
    expect(error).toMatchObject({ errors: [{ name: `TicketShopRefusal field_malformed at events/${AHORN}` }] });
  });
});

describe("an administrator's save", () => {
  it("sends what it changed and nothing else", async () => {
    spiele = [spielOf(AHORN), spielOf(BIRKE)];
    await runTicketPass();
    look();

    spiele = [spielOf(AHORN), spielOf(BIRKE, { start: "2099-04-18T16:00:00Z" })];
    announceSoon();
    announceSoon();
    await behindTheResponse();
    expect(look()).toStrictEqual([BIRKE]);
  });

  // The harm: a mistaken cancellation landed unanswered and put right at once stands until the next hour, its buyers mailed.
  it("takes back a cancellation whose answer was lost", async () => {
    spiele = [spielOf(AHORN)];
    await runTicketPass();
    spiele = [spielOf(AHORN, { sonderereignis: "ausgefallen" })];
    shop.answerLost = true;
    announceSoon();
    await behindTheResponse();
    expect(shop.events.get(AHORN)?.cancelled).toBe(true);

    spiele = [spielOf(AHORN)];
    shop.answerLost = false;
    announceSoon();
    await behindTheResponse();
    expect(shop.events.get(AHORN)?.cancelled).toBe(false);
  });

  it("schedules nothing under a restore's hold", () => {
    settings.RESTORE_HOLD = "on";
    announceSoon();
    expect(afterTasks).toHaveLength(0);
  });
});

describe("the Spielplan's removal", () => {
  it("cancels every match of the season first", async () => {
    spiele = [spielOf(AHORN), spielOf(BIRKE)];
    await runTicketPass();
    const undraw = vi.fn(() => {
      expect([...shop.events.values()].map(({ cancelled }) => cancelled)).toStrictEqual([true, true]);
      return Promise.resolve();
    });
    await undrawWithTickets("2027", undraw);
    expect(undraw).toHaveBeenCalledOnce();
  });

  // The harm: tickets sold for matches the site has forgotten, whose buyers nobody pays back.
  it("removes nothing while the shop does not answer", async () => {
    spiele = [spielOf(AHORN)];
    await runTicketPass();
    shop.down = true;
    const undraw = vi.fn(() => Promise.resolve());

    await expect(undrawWithTickets("2027", undraw)).rejects.toBeInstanceOf(TicketsNotCancelledError);
    expect(undraw).not.toHaveBeenCalled();
    shop.down = false;
    await behindTheResponse();
  });

  // The harm: every buyer paid back for matches that stand.
  it.each(["off", "on"])("takes the cancellations back where the removal is refused, a restore's hold %s", async (hold) => {
    settings.RESTORE_HOLD = hold;
    spiele = [spielOf(AHORN)];
    await runTicketPass();
    look();
    // Another season's match, which differs from what was last said: under a hold it is not to be announced.
    spiele = [spielOf(AHORN), spielOf(BIRKE, { saison_id: "2028" })];
    await expect(undrawWithTickets("2027", () => Promise.reject(new Error("refused")))).rejects.toThrow("refused");
    expect(shop.events.get(AHORN)?.cancelled).toBe(true);

    await behindTheResponse();
    expect(shop.events.get(AHORN)?.cancelled).toBe(false);
    expect(look()).toStrictEqual([AHORN, AHORN]);
  });
});

// The harm: every match's sale goes stale, and a late cancellation is never sent.
it("runs as an hourly job once the site is connected", async () => {
  const { loadJobs } = await import("../../scheduler");
  expect((await loadJobs()).jobs.map(({ name }) => name)).toContain("tickets");
});

// The harm: tickets sold for matches the site has forgotten, by a removal refused while the next one waited.
it("sells no match again that a second removal has taken away meanwhile", async () => {
  spiele = [spielOf(AHORN)];
  await runTicketPass();
  await expect(undrawWithTickets("2027", () => Promise.reject(new Error("refused")))).rejects.toThrow("refused");
  await undrawWithTickets("2027", () => {
    spiele = [];
    return Promise.resolve();
  });

  await behindTheResponse();
  expect(shop.events.get(AHORN)?.cancelled).toBe(true);
});

/* The league's site runs before its StubPunch does: without an address or a key nothing of it may run, ask or fail. */
describe.each([
  ["neither address nor key", undefined, undefined],
  ["no key", SHOP, undefined],
  ["no address", undefined, "fabricated-website-key"],
])("with %s", (_name, url, held) => {
  it("runs no job, schedules nothing, asks nobody and removes a Spielplan as before", async () => {
    settings.STUBPUNCH_URL = url;
    key = held;
    const asked = calls.length;
    const read = backend.sent.length;

    const { loadJobs } = await import("../../scheduler");
    expect((await loadJobs()).jobs.map(({ name }) => name)).not.toContain("tickets");
    announceSoon();
    expect(afterTasks).toHaveLength(0);
    const undraw = vi.fn(() => Promise.resolve());
    await undrawWithTickets("2027", undraw);
    expect(undraw).toHaveBeenCalledOnce();
    expect([calls.length, backend.sent.length]).toStrictEqual([asked, read]);
  });
});
