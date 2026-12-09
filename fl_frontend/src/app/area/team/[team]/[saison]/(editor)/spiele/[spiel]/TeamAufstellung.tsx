"use client";

import { useAufstellungEditor } from "@/features/aufstellungen/useAufstellungEditor";
import { EditorPage } from "@/kit/EditorPage";

import { saveAufstellung } from "./saveAufstellung";

import type { BoxRules } from "@/core/boxRules";
import type { Copy } from "@/core/copy";
import type { AufstellungEditing } from "@/features/aufstellungen/useAufstellungEditor";
import type { CalloutProps } from "@/kit/Callout";
import type { ChipProps } from "@/kit/Chip";
import type { PageTitle } from "@/kit/RailFrame";

/**
 * The line-up's editor at the team's address: its save names the club the page was read for, which the shared editor
 * does not know.
 */
export function TeamAufstellung({
  team,
  rules,
  title,
  chip,
  lead,
  closed,
  callout,
  ...editing
}: Omit<AufstellungEditing, "save"> & {
  team: string;
  rules: BoxRules;
  title: PageTitle;
  chip?: ChipProps;
  lead: Copy;
  closed?: Copy;
  /** Where the club's contact turns when the match goes wrong on its day. */
  callout?: CalloutProps;
}) {
  const { editor, barText, block } = useAufstellungEditor({
    ...editing,
    save: (change) => saveAufstellung({ ...change, team_id: team }),
  });
  return (
    <EditorPage
      title={title}
      chip={chip}
      lead={lead}
      editor={editor}
      rules={rules}
      barText={barText}
      closed={closed}
      callout={callout}
      sections={[{ id: "aufstellung", block }]}
    />
  );
}
