import { KONTAKT_LINK } from "@/core/brand";
import { AREA_COPY } from "@/core/copy/area";

import { getAccountEinwilligungen } from "./queries";

import type { Copy } from "@/core/copy";
import type { TeamSeat } from "@/features/roles/personGuards";
import type { ProseText } from "@/kit/Prose";

const WORDS = AREA_COPY.spielTrouble;

/**
 * Where a person turns when a match goes wrong on its day: a contact who allowed WhatsApp on the seat's club and season
 * to the league's group of their Gruppe, anyone else, a referee among them, to the league's mailbox.
 */
export async function spielTroubleOf(seat?: Pick<TeamSeat, "team_id" | "saison_id">): Promise<{ tone: "info"; title: Copy; text: ProseText }> {
  const inGroup =
    seat !== undefined &&
    (await getAccountEinwilligungen()).seats.some(
      (held) => held.team_id === seat.team_id && held.saison_id === seat.saison_id && held.scope === "kontakt_data_whatsapp",
    );
  return { tone: "info", title: WORDS.title, text: inGroup ? [WORDS.inGroup] : WORDS.byMail(KONTAKT_LINK) };
}
