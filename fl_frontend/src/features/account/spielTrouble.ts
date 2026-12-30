import { KONTAKT_LINK } from "@/core/brand";
import { AREA_COPY } from "@/core/copy/area";

import { getAccountEinwilligungen } from "./queries";

import type { Copy } from "@/core/copy";
import type { TeamSeat } from "@/features/roles/personGuards";
import type { ProseText } from "@/kit/Link";

const WORDS = AREA_COPY.spielTrouble;

type Trouble = { tone: "info"; title: Copy; text: ProseText };

const troubleIn = (group: Copy | null): Trouble => ({
  tone: "info",
  title: WORDS.title,
  text: group === null ? WORDS.byMail(KONTAKT_LINK) : [group],
});

/**
 * Where a contact turns when a match goes wrong on its day: who allowed WhatsApp on the seat's club and season to the
 * league's group of their Gruppe, anyone else to the league's mailbox.
 */
export async function seatSpielTrouble(seat: Pick<TeamSeat, "team_id" | "saison_id">): Promise<Trouble> {
  const { seats } = await getAccountEinwilligungen();
  const inGroup = seats.some((held) => held.team_id === seat.team_id && held.saison_id === seat.saison_id && held.einwilligung.whatsapp);
  return troubleIn(inGroup ? WORDS.inSeatGroup : null);
}

/** The same for a referee, whose consent stands on their own record and names no Gruppe; one retired has left the group. */
export async function schiedsrichterSpielTrouble(): Promise<Trouble> {
  const { schiedsrichter } = await getAccountEinwilligungen();
  return troubleIn(schiedsrichter.some(({ einwilligung, givable }) => givable && einwilligung.whatsapp) ? WORDS.inSchiedsrichterGroup : null);
}
