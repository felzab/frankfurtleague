import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { ERASED_ACTOR_MARKER } from "@/core/erasedActor";
import { formatInstantShort } from "@/core/format";
import { FLActorRole } from "@/core/generated/client/types";
import { ownKeyOf } from "@/core/ownKeyOf";
import { SERVER_COPY } from "@/core/serverCopy";

import { actorWords } from "./filters";

import type { Words } from "@/core/copy";
import type { FLAction, FLActionLogEntry } from "@/core/generated/client/types";
import type { TableRow } from "@/kit/Table";

const WORDS = ADMIN_COPY.actionLog;

const isPass = (action: FLAction) => ownKeyOf(WORDS.passNoun, action);

/** The stored label may be the marker an erasure left in place of an address. */
function aboutOf({ action, saison_id, spiel_nr, label, count, schiedsrichter }: FLActionLogEntry): Words | null {
  if (isPass(action) && label !== null) return WORDS.passRecord(WORDS.passNoun[action], { record: label });
  if (isPass(action) && count !== null) return WORDS.passCount(WORDS.passNoun[action], count);
  if (schiedsrichter !== null) return { record: schiedsrichter };
  if (action === "registrierung.admitted" && count !== null && count > 0) return WORDS.admittedOthers(count);
  if (saison_id !== null) {
    const saison = COPY.shared.saisonName(saison_id);
    // A fixture's number repeats each season, so the row keeps the season beside it; a group swap's label names its clubs.
    if (spiel_nr !== null) return SERVER_COPY.saison.labelled(saison, COPY.spielplan.number(spiel_nr));
    return label === null ? saison : SERVER_COPY.saison.labelled(saison, { record: label });
  }
  if (label === null) return null;
  return label === ERASED_ACTOR_MARKER ? ADMIN_COPY.erasedActor : { record: label };
}

/** A contact person is named by role and team, and never by name. A fixture's answer may stand with no team. */
function whoOf({ by, team }: FLActionLogEntry): Words {
  if (by !== FLActorRole.kontakt) return actorWords(by);
  return team === null ? WORDS.actor.kontaktpersonNoTeam : WORDS.actor.kontaktperson({ record: team });
}

export function rowOf(entry: FLActionLogEntry): TableRow {
  const word = WORDS.action[entry.action];
  const about = aboutOf(entry);
  return {
    id: entry.id,
    name: about === null ? word : SERVER_COPY.saison.labelled(word, about),
    cells: { who: whoOf(entry), when: { record: formatInstantShort(entry.at) } },
  };
}
