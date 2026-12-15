"use client";

import { COPY } from "@/core/copy/shared";
import { FLAufstellungFormation } from "@/core/generated/client/types";
import { Aufstellung, aufstellungMoves, aufstellungStarters } from "@/kit/Aufstellung";
import { useEditor } from "@/kit/useEditor";

import { LINE_NAMES, linesOf, STARTERS_MAX } from "./constants";
import { draftOf, REFUSED_PUPIL } from "./payload";

import type { ActionAnswer } from "@/core/action";
import type { FLAufstellungEntry, FLAufstellungLast } from "@/core/generated/client/types";
import type { AufstellungSpieler, AufstellungValue, AufstellungWords, FormationChoice } from "@/kit/Aufstellung";
import type { EditorSave } from "@/kit/useEditor";

type AufstellungSave = EditorSave<AufstellungValue, number | null>;

/** Every formation the backend serves, in its order, the choice of none last. */
const FORMATIONS: ReadonlyArray<FormationChoice> = Object.values(FLAufstellungFormation).map((id) => ({
  id,
  label: COPY.aufstellung.formations[id],
  lines: linesOf(id),
}));

export type AufstellungEditing = {
  /**
   * `version` is `null` where none is stored, and so is `formation`; an entry naming nobody shows read-only and goes
   * back as stored, on the spot the draft holds for it.
   */
  aufstellung: {
    id: string;
    version: number | null;
    formation: FLAufstellungFormation | null;
    spieler: ReadonlyArray<FLAufstellungEntry>;
    last: FLAufstellungLast | null;
  };
  spieler: ReadonlyArray<AufstellungSpieler>;
  words: AufstellungWords;
  /** The line-up stands read-only while the editor is closed, which its caller alone can tell. */
  readOnly?: boolean;
  /** The match's clock has passed the team's lock, after which the league alone still changes the line-up. */
  pastLock?: boolean;
  save: (change: AufstellungSave) => Promise<ActionAnswer<number>>;
};

/** It knows nothing of whose address it stands at, so the page's own editor places what it returns and hands it the save. */
export function useAufstellungEditor({ aufstellung, spieler, words, readOnly, pastLock, save }: AufstellungEditing) {
  // The draft the save builds its entries from too, so a spot the editor shows is the spot the write receives.
  const { drafted, nameless } = draftOf(aufstellung);
  const record = { id: aufstellung.id, version: aufstellung.version, values: drafted };
  const editor = useEditor<AufstellungValue, number | null>(record, save, { countOf: aufstellungMoves });
  const { draft, set } = editor;
  const { last } = aufstellung;

  return {
    editor,
    // The starters alone: beside the count of moves it fits a phone's bar, where the longer line pushes the count out.
    barText: COPY.aufstellung.startelfCount(aufstellungStarters(draft, nameless), STARTERS_MAX),
    block: (
      <Aufstellung
        boxOf={(id) => `${REFUSED_PUPIL}${id}`}
        spieler={spieler}
        value={draft}
        nameless={nameless}
        onChange={(next) => {
          set("formation", next.formation);
          set("spots", next.spots);
          set("bench", next.bench);
        }}
        formations={FORMATIONS}
        lineNames={LINE_NAMES}
        last={
          last === null
            ? null
            : { formation: last.formation, spieler: last.spieler.map(({ spieler_id, slot }) => ({ id: spieler_id, slot })), bench: last.bench }
        }
        startersMax={STARTERS_MAX}
        words={words}
        readOnly={readOnly}
        pastLock={pastLock}
      />
    ),
  };
}
