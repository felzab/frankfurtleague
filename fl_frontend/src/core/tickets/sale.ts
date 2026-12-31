import { now } from "../clock";
import { listedEvent } from "./shop";

import type { ShopEvent } from "./shop";

/** What a match's page says of its online sale: where to buy, when that begins, or that no place is left. */
export type TicketSale =
  { readonly kind: "open"; readonly link: string } | { readonly kind: "opens"; readonly at: Date } | { readonly kind: "sold_out" };

/** `null` in every other state, a match not yet on sale for want of something and one behind it alike. */
export function saleOf(events: readonly ShopEvent[], spielId: string): TicketSale | null {
  const event = listedEvent(events, spielId)?.event;
  switch (event?.state) {
    case "open":
      return { kind: "open", link: event.link };
    case "opens_at": {
      if (event.opens_at === undefined) return null;
      const at = new Date(event.opens_at);
      // The list is up to minutes old, and the sale opens by itself in between.
      return at <= now() ? { kind: "open", link: event.link } : { kind: "opens", at };
    }
    case "sold_out":
      return { kind: "sold_out" };
    default:
      return null;
  }
}
