import "server-only";

import { z } from "zod";

import { frontend_config, stubpunchKey } from "../config";
import { boundCall } from "../requestScope";
import { SECOND_MS } from "../timeUnits";

/** Whether the site sells through StubPunch: without its address or without the key nothing of tickets shows, runs or is sent. */
export const ticketsConnected = (): boolean => frontend_config.STUBPUNCH_URL !== undefined && stubpunchKey() !== undefined;

// Short, since a visitor's page waits for the answer; a call it cuts is sent again by the next hourly pass.
const SHOP_TIMEOUT_MS = 3 * SECOND_MS;

/** An event as an announcement states it: the shop takes the whole event each time, a field left out being removed. */
export interface Announcement {
  readonly event_type: string;
  readonly title: string;
  readonly place?: {
    readonly name: string;
    readonly street: string;
    readonly house_number: string;
    readonly postcode: string;
    readonly district: string;
    readonly city: string;
  };
  readonly start?: string;
  readonly performers?: string;
  readonly cancelled: boolean;
}

const ShopEventSchema = z.object({
  number: z.string(),
  state: z.string(),
  opens_at: z.iso.datetime().optional(),
  // A visitor follows it, so no other scheme passes.
  link: z.url({ protocol: /^https?$/ }),
});

const ShopEventsSchema = z.object({ events: z.array(ShopEventSchema) });

const RefusalSchema = z.object({ code: z.string() });

export type ShopEvent = z.output<typeof ShopEventSchema>;

/** The shop refusing the call at `path`, `code` its own name for the reason where the answer carries one. */
export class TicketShopRefusal extends Error {
  readonly statusCode: number;
  readonly code: string | undefined;

  constructor(path: string, statusCode: number, code: string | undefined) {
    super(`The ticket shop answered ${String(statusCode)}.`);
    // The log writes an error's name alone, so the name says which refusal it was and of which match.
    this.name = `TicketShopRefusal ${code ?? String(statusCode)} at ${path}`;
    this.statusCode = statusCode;
    this.code = code;
  }
}

async function call(path: string, init: RequestInit = {}): Promise<unknown> {
  const key = stubpunchKey();
  if (frontend_config.STUBPUNCH_URL === undefined || key === undefined) throw new Error("The ticket shop is not connected.");

  const response = await fetch(new URL(`/api/v1/${path}`, frontend_config.STUBPUNCH_URL), {
    ...init,
    headers: { Authorization: `Bearer ${key}`, ...(init.body === undefined ? {} : { "Content-Type": "application/json" }) },
    // A redirect would carry the key to whatever address it names.
    redirect: "error",
    signal: boundCall(SHOP_TIMEOUT_MS),
  });
  if (response.ok) return response.json();

  const refusal = RefusalSchema.safeParse(await response.json().catch(() => null));
  throw new TicketShopRefusal(path, response.status, refusal.data?.code);
}

/** Every event ahead and those begun within the last two weeks, as the shop lists them. */
export async function listShopEvents(): Promise<readonly ShopEvent[]> {
  return ShopEventsSchema.parse(await call("events", { cache: "no-store" })).events;
}

/** Announces one event under `number`, or says anew what it is; the same call again changes nothing. */
export async function announceEvent(number: string, announcement: Announcement): Promise<void> {
  await call(`events/${encodeURIComponent(number)}`, { method: "PUT", body: JSON.stringify(announcement) });
}

/** The nth number of one match: its id, then `-2` and on, since a cancelled event whose money went back keeps its number. */
export const numberOf = (spielId: string, turn: number): string => (turn === 1 ? spielId : `${spielId}-${String(turn)}`);

/** The match's event the shop lists under its latest number, and which turn that is; `undefined` where it lists none. */
export function listedEvent(events: readonly ShopEvent[], spielId: string): { event: ShopEvent; turn: number } | undefined {
  let latest: { event: ShopEvent; turn: number } | undefined;
  for (const event of events) {
    const [id, suffix, ...rest] = event.number.split("-");
    const turn = suffix === undefined ? 1 : Number(suffix);
    if (id !== spielId || rest.length > 0 || !Number.isInteger(turn)) continue;
    if (latest === undefined || turn > latest.turn) latest = { event, turn };
  }
  return latest;
}
