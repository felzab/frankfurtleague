"use client";

import { COPY } from "@/core/copy/shared";
import { Aufstellung, aufstellungMoves, aufstellungStarters } from "@/kit/Aufstellung";
import { EditorPage } from "@/kit/EditorPage";
import { useEditor } from "@/kit/useEditor";

import { STARTERS_MAX } from "./constants";
import { draftOf, REFUSED_PUPIL } from "./payload";

import type { ActionAnswer } from "@/core/action";
import type { FLAufstellungEntry, FLAufstellungFormation, FLAufstellungLast } from "@/core/generated/client/types";
import type { AufstellungSpieler, AufstellungValue, AufstellungWords } from "@/kit/Aufstellung";
import type { EditorSave } from "@/kit/useEditor";
import type { ComponentProps } from "react";

/** The line-up's editor at the league's address and at the team's, each page handing it the save of its own lane. */
export function AufstellungEditor({
  team,
  aufstellung,
  spieler,
  words,
  pastLock,
  save,
  closed,
  ...page
}: {
  /** The club the page was read for, which the save names. */
  team: string;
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
  /** The match's clock has passed the team's lock, after which the league alone still changes the line-up. */
  pastLock?: boolean;
  save: (change: EditorSave<AufstellungValue, number | null> & { team_id: string }) => Promise<ActionAnswer<number>>;
} & Pick<ComponentProps<typeof EditorPage>, "rules" | "title" | "chip" | "lead" | "closed" | "callout">) {
  // The draft the save builds its entries from too, so a spot the editor shows is the spot the write receives.
  const { drafted, nameless } = draftOf(aufstellung);
  const record = { id: aufstellung.id, version: aufstellung.version, values: drafted };
  const editor = useEditor<AufstellungValue, number | null>(record, (change) => save({ ...change, team_id: team }), {
    countOf: aufstellungMoves,
  });
  const { draft, set } = editor;
  const { last } = aufstellung;

  return (
    <EditorPage
      {...page}
      closed={closed}
      editor={editor}
      // The starters alone: beside the count of moves it fits a phone's bar, where the longer line pushes the count out.
      barText={COPY.aufstellung.startelfCount(aufstellungStarters(draft, nameless), STARTERS_MAX)}
      sections={[
        {
          id: "aufstellung",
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
              last={last === null ? null : draftOf(last).drafted}
              words={words}
              readOnly={closed !== undefined}
              pastLock={pastLock}
            />
          ),
        },
      ]}
    />
  );
}
