"use client";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { AddressFields } from "@/kit/AddressFields";
import { CardActRow } from "@/kit/Card";
import { EditorPage } from "@/kit/EditorPage";
import { Section } from "@/kit/Section";
import { ACTIVE_CHIP, RETIRED_CHIP } from "@/kit/stateChips";
import { TextField } from "@/kit/TextField";
import { useEditor } from "@/kit/useEditor";

import { saveSpielort } from "./saveSpielort";
import { reactivateSpielort, retireSpielort } from "./spielortActs";

import type { BoxRules } from "@/core/boxRules";
import type { Copy } from "@/core/copy";
import type { CardActRowProps } from "@/kit/Card";
import type { DangerAct } from "@/kit/EditorPage";
import type { PageTitle } from "@/kit/RailFrame";
import type { EditorRecord } from "@/kit/useEditor";
import type { SpielortValues } from "./spielortValues";

const WORDS = ADMIN_COPY.spielort;
const RETIRE_CONSEQUENCE = ADMIN_COPY.retireConsequence(WORDS.withArticle, COPY.page.spiele);

export function SpielortEditor({
  title,
  record,
  rules,
  retired,
  locked,
  spiele,
}: {
  title: PageTitle;
  record: EditorRecord<SpielortValues>;
  rules: BoxRules;
  retired: boolean;
  /** Why the retirement cannot run: a match still to come is booked at the venue. */
  locked?: Copy;
  /** The matches still to come at the venue, each leading to its editor. */
  spiele: ReadonlyArray<CardActRowProps & { id: string }>;
}) {
  const editor = useEditor(record, saveSpielort);
  const { draft, set } = editor;

  const danger: DangerAct = retired
    ? {
        name: COPY.shared.withObject(COPY.spielplan.fact.spielort, "reactivate"),
        confirm: {
          verb: "reactivate",
          subject: COPY.spielplan.fact.spielort,
          tone: "primary",
          onConfirm: () => reactivateSpielort({ id: record.id }),
        },
      }
    : {
        name: COPY.shared.withObject(COPY.spielplan.fact.spielort, "retire"),
        consequence: RETIRE_CONSEQUENCE,
        ...(locked === undefined ? {} : { locked }),
        confirm: {
          verb: "retire",
          subject: COPY.spielplan.fact.spielort,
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
          title: COPY.spielplan.fact.spielort,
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
                label={COPY.shared.mietpreis}
                name="default_mietpreis"
                holds={5}
                kind="digits"
                unit={COPY.shared.unit.euro}
                {...(spiele.length > 0 && draft.default_mietpreis !== record.values.default_mietpreis
                  ? { consequence: WORDS.mietpreisReach }
                  : {})}
                value={draft.default_mietpreis}
                onChange={(price) => set("default_mietpreis", price)}
              />
              <TextField
                label={COPY.spielplan.fact.spielortNote}
                name="note"
                kind="paragraph"
                description={WORDS.noteDescription}
                value={draft.note}
                onChange={(note) => set("note", note)}
              />
            </>
          ),
        },
        {
          id: "adresse",
          title: COPY.shared.address.title,
          fields: <AddressFields draft={{ values: draft, set }} />,
        },
        // Edge to edge in a box of its own, as a list of records is.
        ...(spiele.length === 0
          ? []
          : [
              {
                id: "spiele",
                block: (
                  <Section
                    title={COPY.page.spiele}
                    list={spiele.map(({ id, ...row }) => (
                      <CardActRow
                        key={id}
                        {...row}
                      />
                    ))}
                  />
                ),
              },
            ]),
      ]}
    />
  );
}
