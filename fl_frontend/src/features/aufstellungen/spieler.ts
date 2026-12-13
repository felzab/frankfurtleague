import { COPY } from "@/core/copy/shared";
import { SERVER_COPY } from "@/core/serverCopy";
import { rolleMarkOf, shirtNumber, spielerName } from "@/features/spieler/spielerName";
import { NOMINEE_CHIP } from "@/kit/stateChips";

import { STARTERS_MAX } from "./constants";

import type { Words } from "@/core/copy";
import type { FLAufstellungResponse, FLAufstellungSpieler } from "@/core/generated/client/types";
import type { AufstellungSpieler, AufstellungWords } from "@/kit/Aufstellung";
import type { ChipProps } from "@/kit/Chip";

export const AUFSTELLUNG_WORDS: AufstellungWords = {
  picked: SERVER_COPY.saison.spiel.aufstellung,
  rest: COPY.aufstellung.rest,
  startelf: COPY.shared.startelf,
  bank: COPY.shared.bank,
  formation: COPY.aufstellung.formation,
  last: COPY.shared.withObject(COPY.aufstellung.last, "adopt"),
  lineUp: COPY.shared.verb.lineUp,
  remove: COPY.shared.verb.remove,
  more: COPY.aufstellung.more,
  none: { kind: "none", plural: SERVER_COPY.saison.spiel.aufstellung },
  noKader: { kind: "none", plural: COPY.shared.kader, one: true },
  nomineeLocked: COPY.aufstellung.nomineeLocked(STARTERS_MAX),
  anonymous: COPY.shared.anonymous,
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

function chipOf({ is_nachnominiert }: Pick<FLAufstellungSpieler, "is_nachnominiert">): ChipProps | undefined {
  return is_nachnominiert ? NOMINEE_CHIP : undefined;
}

/** The name under a pupil's mark: the first name and the surname's initial, which a spot's width holds. */
function shortName({ first_name, last_name }: Pick<FLAufstellungSpieler, "first_name" | "last_name">): Words {
  if (first_name === null) return COPY.shared.anonymous;
  const initial = last_name?.charAt(0);
  return { record: initial === undefined || initial === "" ? first_name : `${first_name} ${initial}.` };
}

function aufstellungSpielerOf(spieler: FLAufstellungSpieler, gone: boolean): AufstellungSpieler {
  const mark = rolleMarkOf(spieler.rolle);
  const chip = chipOf(spieler);
  return {
    id: spieler.spieler_id,
    name: spielerName(spieler),
    short: shortName(spieler),
    nummer: shirtNumber(spieler.nummer),
    ...(spieler.position === null ? {} : { position: { record: spieler.position } }),
    ...(mark === undefined ? {} : { mark }),
    ...(chip === undefined ? {} : { chip }),
    ...(spieler.is_nachnominiert ? { nominee: true } : {}),
    // A pupil the stored line-up names whom the squad no longer holds: deregistered or erased since.
    ...(gone ? { gone: COPY.kader.deregistered } : {}),
  };
}

export function spielerOf(read: Pick<FLAufstellungResponse, "kader" | "named">): AufstellungSpieler[] {
  return [
    ...read.kader.map((spieler) => aufstellungSpielerOf(spieler, false)),
    ...read.named.map((spieler) => aufstellungSpielerOf(spieler, true)),
  ];
}
