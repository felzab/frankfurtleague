"use client";

import { COPY } from "@/core/copy/shared";
import { Lineup, lineupMoves, lineupStarters, lineupValue } from "@/kit/Lineup";
import { useEditor } from "@/kit/useEditor";

import { STARTERS_MAX } from "./constants";
import { REFUSED_ROW } from "./payload";

import type { ActionAnswer } from "@/core/action";
import type { FLAufstellungEntry } from "@/core/generated/client/types";
import type { LineupPlayer, LineupValue, LineupWords } from "@/kit/Lineup";
import type { EditorSave } from "@/kit/useEditor";

type AufstellungSave = EditorSave<LineupValue, number | null>;

export type AufstellungEditing = {
  /** `version` is `null` where none is stored, and an entry naming nobody shows read-only and goes back as stored. */
  aufstellung: { id: string; version: number | null; spieler: ReadonlyArray<FLAufstellungEntry> };
  players: ReadonlyArray<LineupPlayer>;
  words: LineupWords;
  /** How the block's acts stand while the editor is closed, which its caller alone can tell. */
  acts?: "locked" | "out";
  save: (change: AufstellungSave) => Promise<ActionAnswer<number>>;
};

/** It knows nothing of whose address it stands at, so the page's own editor places what it returns and hands it the save. */
export function useAufstellungEditor({ aufstellung, players, words, acts, save }: AufstellungEditing) {
  const named = aufstellung.spieler.flatMap(({ spieler_id, starts }) => (spieler_id === null ? [] : [{ spieler_id, starts }]));
  const nameless = aufstellung.spieler.filter((entry) => entry.spieler_id === null).map(({ starts }) => ({ starts }));
  const record = {
    id: aufstellung.id,
    version: aufstellung.version,
    // In the block's one order, or a pupil named and taken out again would leave the draft counted as changed.
    values: lineupValue(
      named.map((entry) => entry.spieler_id),
      named.filter((entry) => entry.starts).map((entry) => entry.spieler_id),
    ),
  };
  const editor = useEditor<LineupValue, number | null>(record, save, { countOf: lineupMoves });
  const { draft, set } = editor;

  return {
    editor,
    // The starters alone: beside the count of moves it fits a phone's bar, where the longer line pushes the count out.
    barText: COPY.aufstellung.startelfCount(lineupStarters(draft, nameless), STARTERS_MAX),
    block: (
      <Lineup
        boxOf={(id) => `${REFUSED_ROW}${id}`}
        players={players}
        value={draft}
        nameless={nameless}
        onChange={(next) => {
          set("picked", next.picked);
          set("starters", next.starters);
        }}
        startersMax={STARTERS_MAX}
        words={words}
        acts={acts}
      />
    ),
  };
}
