"use client";

import { COPY } from "@/core/copy/shared";
import { FLAufstellungFormation, FLSpielerPosition } from "@/core/generated/client/types";
import { Aufstellung, aufstellungMoves, aufstellungStarters } from "@/kit/Aufstellung";
import { useEditor } from "@/kit/useEditor";

import { STARTERS_MAX } from "./constants";
import { draftOf, REFUSED_PUPIL } from "./payload";

import type { ActionAnswer } from "@/core/action";
import type { FLAufstellungEntry, FLAufstellungLast } from "@/core/generated/client/types";
import type { AufstellungSpieler, AufstellungWords, FormationChoice } from "@/kit/Aufstellung";
import type { PitchLines } from "@/kit/Pitch";
import type { EditorSave } from "@/kit/useEditor";
import type { Drafted } from "./payload";

type AufstellungSave = EditorSave<Drafted, number | null>;

/** A formation's lines on the pitch from its name, the keeper's first: „4-4-2“ is four, four and two before him. */
function linesOf(formation: FLAufstellungFormation): PitchLines | null {
  if (formation === FLAufstellungFormation.ohne) return null;
  const [defence = 0, midfield = 0, attack = 0] = formation.split("-").map(Number);
  return [1, defence, midfield, attack];
}

/** Every formation the backend serves, in its order, the choice of none last. */
const FORMATIONS: ReadonlyArray<FormationChoice<FLAufstellungFormation>> = Object.values(FLAufstellungFormation).map((id) => ({
  id,
  label: COPY.aufstellung.formations[id],
  lines: linesOf(id),
}));

/**
 * The pitch's lines by the squad's positions, which a pupil's own `position` matches: every formation holds three
 * outfield lines, so the keeper's is „Tor“, and the others from the back „Abwehr“, „Mittelfeld“ and „Angriff“.
 */
const LINE_NAMES = [
  { record: FLSpielerPosition.Tor },
  { record: FLSpielerPosition.Abwehr },
  { record: FLSpielerPosition.Mittelfeld },
  { record: FLSpielerPosition.Angriff },
] as const;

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
  save: (change: AufstellungSave) => Promise<ActionAnswer<number>>;
};

/** It knows nothing of whose address it stands at, so the page's own editor places what it returns and hands it the save. */
export function useAufstellungEditor({ aufstellung, spieler, words, readOnly, save }: AufstellungEditing) {
  // The draft the save builds its entries from too, so a spot the editor shows is the spot the write receives.
  const { drafted, nameless } = draftOf(aufstellung);
  const record = { id: aufstellung.id, version: aufstellung.version, values: drafted };
  const editor = useEditor<Drafted, number | null>(record, save, { countOf: aufstellungMoves });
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
          set("startelf", next.startelf);
          set("bank", next.bank);
        }}
        formations={FORMATIONS}
        lineNames={LINE_NAMES}
        last={
          last === null ? null : { formation: last.formation, spieler: last.spieler.map(({ spieler_id, slot }) => ({ id: spieler_id, slot })) }
        }
        startersMax={STARTERS_MAX}
        words={words}
        readOnly={readOnly}
      />
    ),
  };
}
