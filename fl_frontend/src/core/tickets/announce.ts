import "server-only";

import { passBehindTheResponse } from "../afterResponse";
import { now } from "../clock";
import { frontend_config } from "../config";
import { spieleGetAnnouncements } from "../generated/client/sdk";
import { logger } from "../logging";
import { requestWriteMayStand } from "../requestScope";
import { SERVER_COPY } from "../serverCopy";
import { takesPlace } from "../sonderereignis";
import { announceEvent, listedEvent, listShopEvents, numberOf, ticketsConnected, TicketShopRefusal } from "./shop";

import type { FLSpielAnnouncement } from "../generated/client/types";
import type { Announcement, ShopEvent } from "./shop";

/** The key of the event type made for the league in StubPunch, which gives each match its price, places and sale period. */
const EVENT_TYPE = "ligaspiel";

/** No match is called off and played after all more often than this. */
const TURNS_MAX = 9;

/** The ground as the shop takes it: a house number opens with a digit there, and a dash in its place means none. */
function placeOf({ name, address }: NonNullable<FLSpielAnnouncement["spielort"]>): NonNullable<Announcement["place"]> {
  return { name, ...address, house_number: /^\d/.test(address.house_number) ? address.house_number : "" };
}

function announcementOf(spiel: FLSpielAnnouncement): Announcement {
  const { team1, team2, spielort, start } = spiel;
  return {
    event_type: EVENT_TYPE,
    title: SERVER_COPY.tickets.title(spiel),
    ...(spielort === null ? {} : { place: placeOf(spielort) }),
    ...(start === null ? {} : { start }),
    // Nobody while a side is open: the second name would read as another one, which lets every buyer return their ticket.
    ...(team1 === null || team2 === null ? {} : { performers: `${team1}, ${team2}` }),
    cancelled: !takesPlace(spiel.sonderereignis),
  };
}

interface AnnounceState {
  /** The last piece of work in line, which the next one waits for: the shop takes the calls for one event one after another. */
  last: Promise<unknown>;
  /** Whether a catch-up waits in line, which reads whatever is saved until its turn comes. */
  waiting: boolean;
  /** What each match was last announced as, so that a save sends only what it changed. */
  said: Map<string, string>;
}

const ANNOUNCE_STATE = Symbol.for("fl.ticketAnnouncements");

/** Registered globally, since the bundler may evaluate this module more than once. */
const state: AnnounceState = ((globalThis as { [ANNOUNCE_STATE]?: AnnounceState })[ANNOUNCE_STATE] ??= {
  last: Promise.resolve(),
  waiting: false,
  said: new Map(),
});

function inLine<T>(work: () => Promise<T>): Promise<T> {
  const mine = state.last.then(work, work);
  // Handled here, so a failed piece of work never surfaces as an unhandled rejection beside its caller's own.
  state.last = mine.catch(() => undefined);
  return mine;
}

/** Sends one match under its latest number, and under the next one where the money of a cancelled event already goes back. */
async function say(spiel: FLSpielAnnouncement, announcement: Announcement, events: readonly ShopEvent[]): Promise<void> {
  // Forgotten until the answer: a call cut off may have landed all the same, so the next catch-up says the match again.
  state.said.delete(spiel.id);
  for (let turn = listedEvent(events, spiel.id)?.turn ?? 1; ; turn += 1) {
    try {
      await announceEvent(numberOf(spiel.id, turn), announcement);
      state.said.set(spiel.id, JSON.stringify(announcement));
      return;
    } catch (error) {
      if (!(error instanceof TicketShopRefusal && error.code === "refunds_started" && turn < TURNS_MAX)) throw error;
    }
  }
}

/** Whether the shop has to hear of a match it lists no event for: every one but a match behind it, which nobody buys a ticket for. */
const isOwed = ({ start }: FLSpielAnnouncement, { cancelled }: Announcement): boolean => cancelled || start === null || new Date(start) > now();

/** A refusal of one match's own fields, after which the others can still be announced; any other would meet each of them. */
const isOfOneMatch = (error: unknown): boolean =>
  error instanceof TicketShopRefusal && (error.code === "field_malformed" || error.code === "field_missing");

/** Announces every match, or with `changedOnly` those that differ from what was last said, and answers how many differed. */
async function announce({ changedOnly }: { changedOnly: boolean }): Promise<{ changed: number; failures: readonly unknown[] }> {
  const { spiele } = await spieleGetAnnouncements();
  const matches = spiele.map((spiel) => {
    const announcement = announcementOf(spiel);
    return { spiel, announcement, isNews: state.said.get(spiel.id) !== JSON.stringify(announcement) };
  });
  const due = changedOnly ? matches.filter(({ isNews }) => isNews) : matches;
  if (due.length === 0) return { changed: 0, failures: [] };

  const events = await listShopEvents();
  const failures: unknown[] = [];
  let changed = 0;
  for (const { spiel, announcement, isNews } of due) {
    if (listedEvent(events, spiel.id) === undefined && !isOwed(spiel, announcement)) continue;
    try {
      await say(spiel, announcement, events);
      if (isNews) changed += 1;
    } catch (error) {
      failures.push(error);
      if (!isOfOneMatch(error)) break;
    }
  }
  return { changed, failures };
}

/** The hourly job: every match is said again, so whatever a lost call left behind is put right. */
export async function runTicketPass(): Promise<{ count: { announced: number }; open: number; error?: unknown }> {
  const { changed, failures } = await inLine(() => announce({ changedOnly: false }));
  return { count: { announced: changed }, open: 0, error: failures.length === 0 ? undefined : new AggregateError(failures) };
}

/** What an administrator's save changed about a match, told to the shop behind the response; nothing without a connection. */
export function announceSoon(): void {
  // A restore's hold announces nothing, the first pass after it telling of every match.
  if (!ticketsConnected() || frontend_config.RESTORE_HOLD === "on") return;

  passBehindTheResponse(catchUp);
}

async function catchUp(): Promise<void> {
  if (state.waiting) return;
  state.waiting = true;

  try {
    const { failures } = await inLine(() => {
      state.waiting = false;
      return announce({ changedOnly: true });
    });
    for (const failed of failures) logger.warn("tickets.announce_failed", { failed });
  } catch (failed) {
    // A warning: the hourly pass says every match again, and its failure is what the heartbeat reports.
    logger.warn("tickets.announce_failed", { failed });
  }
}

/** The shop did not take the cancellations a Spielplan's removal needs first, so nothing was removed. */
export class TicketsNotCancelledError extends Error {
  override name = "TicketsNotCancelledError";
}

/**
 * Removes a season's Spielplan by `undraw` once the shop has cancelled every event of its matches, since the site knows
 * none of them afterwards; where either is refused, what was cancelled is announced again.
 */
export async function undrawWithTickets(saisonId: string, undraw: () => Promise<void>): Promise<void> {
  if (!ticketsConnected()) return undraw();

  await inLine(async () => {
    const cancelled = new Set<string>();
    let ofSaison: FLSpielAnnouncement[] = [];
    try {
      try {
        const { spiele } = await spieleGetAnnouncements();
        ofSaison = spiele.filter((spiel) => spiel.saison_id === saisonId);
        const events = ofSaison.length === 0 ? [] : await listShopEvents();
        for (const spiel of ofSaison) {
          const listed = listedEvent(events, spiel.id);
          if (listed === undefined) continue;
          // Before the call, which may land though its answer is lost. One cancelled already is not this removal's to sell again.
          if (listed.event.state !== "cancelled") cancelled.add(spiel.id);
          await say(spiel, { ...announcementOf(spiel), cancelled: true }, events);
        }
      } catch (error) {
        logger.error("tickets.cancel_failed", { failed: error });
        throw new TicketsNotCancelledError();
      }
      await undraw();
    } catch (error) {
      // A removal cut off may land yet, so what is sold again is left to the hourly pass: a match gone by then stays cancelled.
      if (requestWriteMayStand()) for (const spiel of ofSaison) state.said.set(spiel.id, JSON.stringify(announcementOf(spiel)));
      // These alone, since a restore's hold keeps every other match from being announced.
      else passBehindTheResponse(() => sellAgain(cancelled));
      throw error;
    }
  });
}

/** Announces as they stand the matches a refused removal had cancelled; what fails here the hourly pass says again. */
async function sellAgain(cancelled: ReadonlySet<string>): Promise<void> {
  if (cancelled.size === 0) return;

  try {
    await inLine(async () => {
      // Read again, since a removal or a save may have come between: a match gone by now would be sold for good.
      const { spiele } = await spieleGetAnnouncements();
      const events = await listShopEvents();
      for (const spiel of spiele) if (cancelled.has(spiel.id)) await say(spiel, announcementOf(spiel), events);
    });
  } catch (failed) {
    logger.warn("tickets.announce_failed", { failed });
  }
}
