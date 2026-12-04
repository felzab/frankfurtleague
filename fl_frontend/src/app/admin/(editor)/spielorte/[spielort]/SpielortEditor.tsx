"use client";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { AddressFields } from "@/kit/AddressFields";
import { EditorPage } from "@/kit/EditorPage";
import { ACTIVE_CHIP, RETIRED_CHIP } from "@/kit/stateChips";
import { TextField } from "@/kit/TextField";
import { useEditor } from "@/kit/useEditor";

import { saveSpielort } from "./saveSpielort";
import { reactivateSpielort, retireSpielort } from "./spielortActs";

import type { BoxRules } from "@/core/boxRules";
import type { DangerAct } from "@/kit/EditorPage";
import type { PageTitle } from "@/kit/RailFrame";
import type { EditorRecord } from "@/kit/useEditor";
import type { SpielortValues } from "./spielortValues";

const WORDS = ADMIN_COPY.spielort;
const RETIRE_CONSEQUENCE = ADMIN_COPY.retireConsequence(WORDS.withArticle, COPY.page.spiele);
const REACTIVATE_CONSEQUENCE = ADMIN_COPY.reactivateConsequence(WORDS.withArticle);

/**
 * The venue editor: its name and its price, then its address, saved together from the editor's bar, and the danger
 * box retiring the venue, or bringing a retired one back.
 */
export function SpielortEditor({
  title,
  record,
  rules,
  retired,
}: {
  title: PageTitle;
  record: EditorRecord<SpielortValues>;
  /** What the save's lane asks of its boxes, read on the server. */
  rules: BoxRules;
  retired: boolean;
}) {
  const editor = useEditor(record, saveSpielort);
  const { draft, set } = editor;

  const danger: DangerAct = retired
    ? {
        name: COPY.shared.withObject(WORDS.object, "reactivate"),
        consequence: REACTIVATE_CONSEQUENCE,
        confirm: {
          verb: "reactivate",
          subject: WORDS.object,
          consequence: REACTIVATE_CONSEQUENCE,
          tone: "primary",
          onConfirm: () => reactivateSpielort({ id: record.id }),
        },
      }
    : {
        name: COPY.shared.withObject(WORDS.object, "retire"),
        consequence: RETIRE_CONSEQUENCE,
        confirm: {
          verb: "retire",
          subject: WORDS.object,
          consequence: RETIRE_CONSEQUENCE,
          tone: "danger",
          onConfirm: () => retireSpielort({ id: record.id }),
        },
      };

  return (
    <EditorPage
      title={title}
      chip={retired ? RETIRED_CHIP : ACTIVE_CHIP}
      editor={editor}
      rules={rules}
      danger={{ title: ADMIN_COPY.retirement, acts: [danger] }}
      sections={[
        {
          id: "spielort",
          title: WORDS.object,
          // The price is the venue's own, as its name is, so it stands in the venue's box.
          fields: (
            <>
              <TextField
                label={COPY.shared.name}
                name="name"
                kind="text"
                value={draft.name}
                onChange={(name) => set("name", name)}
              />
              <TextField
                label={WORDS.mietpreis}
                name="default_mietpreis"
                holds={5}
                kind="digits"
                unit={COPY.shared.unit.euro}
                value={draft.default_mietpreis}
                onChange={(price) => set("default_mietpreis", price)}
              />
            </>
          ),
        },
        {
          id: "adresse",
          title: COPY.shared.address.title,
          fields: <AddressFields draft={{ values: draft, set }} />,
        },
      ]}
    />
  );
}
