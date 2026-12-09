"use client";

import { ADMIN_COPY } from "@/core/copy/admin";
import { DateField } from "@/kit/DateField";
import { EditorPage } from "@/kit/EditorPage";
import { FieldRows } from "@/kit/FieldRows";
import { useEditor } from "@/kit/useEditor";

import { saveSpieltag } from "./saveSpieltag";
import { requiredOf } from "./spieltagValues";

import type { BoxRules } from "@/core/boxRules";
import type { Copy } from "@/core/copy";
import type { PageTitle } from "@/kit/RailFrame";
import type { EditorRecord } from "@/kit/useEditor";
import type { SpieltagValues } from "./spieltagValues";

const WORDS = ADMIN_COPY.dates;

/** No danger act, since the draw alone makes or removes a matchday. */
export function SpieltagEditor({
  title,
  record,
  rules,
  closed,
}: {
  title: PageTitle;
  record: EditorRecord<SpieltagValues>;
  /** Read on the server, where the save's lane is. */
  rules: BoxRules;
  closed?: Copy;
}) {
  const editor = useEditor(record, saveSpieltag);
  const { draft, set } = editor;

  return (
    <EditorPage
      title={title}
      editor={editor}
      rules={rules}
      // The write takes both dates.
      requiredOf={requiredOf}
      closed={closed}
      sections={[
        {
          id: "period",
          title: WORDS.period,
          fields: (
            <FieldRows>
              <DateField
                label={WORDS.start}
                name="start"
                description={WORDS.startBound}
                value={draft.start}
                onChange={(start) => set("start", start)}
              />
              <DateField
                label={WORDS.end}
                name="end"
                description={WORDS.endBound}
                value={draft.end}
                onChange={(end) => set("end", end)}
                // A span ending before it begins is refused here, before the write sees it.
                {...(draft.start === null ? {} : { minValue: draft.start })}
              />
            </FieldRows>
          ),
        },
      ]}
    />
  );
}
