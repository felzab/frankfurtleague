import { notFound } from "next/navigation";

import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { getSpielPage, getTicketSale } from "@/features/saisons/queries";
import { Link } from "@/kit/Link";

import { headOf, popupFactsOf, sidesOf, sonderereignisCalloutOf, ticketsOf } from "./blocks";
import { TicketLink } from "./TicketLink";

import type { SpielPopupContent } from "@/kit/SpielHead";

/** The ids arrive parsed by the caller. */
export async function spielPopupOf(saison: string, spielId: string): Promise<SpielPopupContent> {
  const page = await getSpielPage(saison, spielId);
  if (page === null) notFound();
  const { spiel, standings } = page;
  const tickets = ticketsOf(spiel, await getTicketSale(spiel.id));
  const { team1, team2 } = sidesOf(spiel);
  return {
    title: ROUTES.spiel.title(team1.name, team2.name),
    act: (
      <>
        {tickets.link !== null && <TicketLink href={tickets.link} />}
        {/* A full page load: a client navigation to this same address is intercepted again as this pop-up. */}
        <Link
          href={ROUTES.spiel.path(saison, spiel.id)}
          placement="button"
          look={tickets.link === null ? "primary" : "secondary"}
          fullPage
          label={COPY.shared.toSpiel}
        />
      </>
    ),
    head: headOf(spiel, page, standings),
    facts: [...popupFactsOf(spiel), ...tickets.facts],
    sonderereignis: sonderereignisCalloutOf(spiel),
  };
}
