import { COPY } from "@/core/copy/shared";
import { SERVER_COPY } from "@/core/serverCopy";
import { rolleMarkOf, shirtNumber, spielerName } from "@/features/spieler/spielerName";

import type { Words } from "@/core/copy";
import type { FLAufstellungResponse, FLAufstellungSpieler } from "@/core/generated/client/types";
import type { AufstellungSpieler, AufstellungWords } from "@/kit/Aufstellung";

export const AUFSTELLUNG_WORDS: AufstellungWords = {
  title: SERVER_COPY.saison.spiel.aufstellung,
  none: { kind: "none", plural: SERVER_COPY.saison.spiel.aufstellung },
  noKader: { kind: "none", plural: COPY.shared.kader, one: true },
};

/**
 * The same words for a finished season's line-up, which takes no more players: an empty line-up or squad says none
 * was recorded, where „Noch kein“ would promise one still to come.
 */
export const CLOSED_AUFSTELLUNG_WORDS: AufstellungWords = {
  ...AUFSTELLUNG_WORDS,
  none: { ...AUFSTELLUNG_WORDS.none, kind: "unrecorded" },
  noKader: { ...AUFSTELLUNG_WORDS.noKader, kind: "unrecorded" },
};

/** The name under a pupil's mark: the first name and the surname's initial, which a spot's width holds. */
function shortName({ first_name, last_name }: Pick<FLAufstellungSpieler, "first_name" | "last_name">): Words {
  if (first_name === null) return COPY.shared.anonymous;
  const initial = last_name?.charAt(0);
  return { record: initial === undefined || initial === "" ? first_name : `${first_name} ${initial}.` };
}

function aufstellungSpielerOf(spieler: FLAufstellungSpieler, gone: boolean): AufstellungSpieler {
  return {
    id: spieler.spieler_id,
    name: spielerName(spieler),
    short: shortName(spieler),
    nummer: shirtNumber(spieler.nummer),
    position: spieler.position === null ? undefined : { record: spieler.position },
    mark: rolleMarkOf(spieler.rolle),
    nominee: spieler.is_nachnominiert,
    // A pupil the league has not released, whom the save refuses newly named.
    ...(!gone && spieler.freigegeben_at === null ? { locked: COPY.shared.state.notReleased } : {}),
    // A pupil the stored line-up names whom the squad no longer holds: deregistered or erased since.
    gone: gone ? COPY.kader.deregistered : undefined,
  };
}

export function spielerOf(read: Pick<FLAufstellungResponse, "kader" | "named">): AufstellungSpieler[] {
  return [
    ...read.kader.map((spieler) => aufstellungSpielerOf(spieler, false)),
    ...read.named.map((spieler) => aufstellungSpielerOf(spieler, true)),
  ];
}
