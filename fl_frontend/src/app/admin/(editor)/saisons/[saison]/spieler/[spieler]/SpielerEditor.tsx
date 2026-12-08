"use client";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { rolleOptions } from "@/features/spieler/options";
import { DateField } from "@/kit/DateField";
import { EditorPage } from "@/kit/EditorPage";
import { Facts } from "@/kit/Facts";
import { Select } from "@/kit/Select";
import { TextField } from "@/kit/TextField";
import { useEditor } from "@/kit/useEditor";

import { saveSpieler } from "./saveSpieler";
import { deregisterSpieler, reactivateSpieler } from "./spielerActs";
import { requiredOf } from "./spielerValues";

import type { BoxRules } from "@/core/boxRules";
import type { Copy } from "@/core/copy";
import type { CalendarDay } from "@/core/format";
import type { FLSpielerRolle } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";
import type { DangerAct } from "@/kit/EditorPage";
import type { Fact } from "@/kit/Facts";
import type { Option } from "@/kit/OptionList";
import type { PageTitle } from "@/kit/RailFrame";
import type { EditorRecord } from "@/kit/useEditor";
import type { ReactElement } from "react";
import type { SpielerValues } from "./spielerValues";

const WORDS = ADMIN_COPY.spieler;
const OBJECT = COPY.shared.spieler;

export function SpielerEditor({
  title,
  chip,
  record,
  saison,
  ended,
  person,
  photo,
  kader,
  einwilligung,
  rules,
  positions,
  stufen,
  takenRollen,
  danger,
}: {
  title: PageTitle;
  chip?: ChipProps;
  record: EditorRecord<SpielerValues>;
  saison: string;
  /** The write refuses every change to a finished season's squad row, while the person's own facts stay open. */
  ended: boolean;
  /** The address stands as a fact, since only an address change moves it. */
  person: readonly Fact[];
  /** The person's standing photo and its removal. */
  photo?: ReactElement;
  /** The team stands as a fact, since no player moves between teams. */
  kader: readonly Fact[];
  /** Facts alone, since only the person changes what they agreed to. */
  einwilligung: readonly Fact[];
  /** Read on the server, where the save's lane is. */
  rules: BoxRules;
  positions: readonly Option[];
  stufen: readonly Option[];
  takenRollen: readonly FLSpielerRolle[];
  /** A return its write would refuse is locked with the reason, such as a club gone from the season or a role taken since. */
  danger: { kind: "deregister" } | { kind: "reactivate"; locked?: Copy };
}) {
  const editor = useEditor(record, (change) => saveSpieler({ ...change, saison }));
  const { draft, set } = editor;
  const of = { id: record.id, saison };
  const locked = danger.kind === "reactivate" ? danger.locked : undefined;

  const dangerAct: DangerAct =
    danger.kind === "reactivate"
      ? {
          // The player, as the deregistration's question names them, so the return asks of the one it took out.
          name: COPY.shared.withObject(OBJECT, "reactivate"),
          confirm: {
            verb: "reactivate",
            subject: OBJECT,
            tone: "primary",
            onConfirm: () => reactivateSpieler(of),
          },
          ...(locked === undefined ? {} : { locked }),
        }
      : {
          name: COPY.shared.withObject(COPY.kader.fromKader, "deregister"),
          consequence: COPY.kader.deregisterConsequence,
          ...(locked === undefined ? {} : { locked }),
          confirm: {
            verb: "deregister",
            subject: OBJECT,
            consequence: COPY.kader.deregisterConsequence,
            tone: "danger",
            onConfirm: () => deregisterSpieler(of),
          },
        };

  return (
    <EditorPage
      title={title}
      chip={chip}
      editor={editor}
      rules={rules}
      // The write takes a birthdate, so an emptied one is required.
      requiredOf={requiredOf}
      locks={ended ? ["sinceEnd"] : []}
      // A finished season's row takes neither act again, so the box is left out rather than drawn locked.
      danger={ended ? undefined : { title: WORDS.kaderEntry, acts: [dangerAct] }}
      sections={[
        {
          id: "person",
          title: WORDS.person,
          fields: (
            <>
              <TextField
                label={COPY.shared.firstName}
                name="first_name"
                kind="text"
                value={draft.first_name}
                onChange={(first_name) => set("first_name", first_name)}
              />
              <TextField
                label={COPY.shared.lastName}
                name="last_name"
                kind="text"
                value={draft.last_name}
                onChange={(last_name) => set("last_name", last_name)}
              />
              <DateField
                label={COPY.shared.facts.birthday}
                name="birth_date"
                value={draft.birth_date as CalendarDay | null}
                onChange={(day) => set("birth_date", day)}
              />
              <Facts facts={person} />
            </>
          ),
        },
        ...(photo === undefined ? [] : [{ id: "photo", title: COPY.shared.photo, fields: photo }]),
        {
          id: "kader",
          title: COPY.shared.kader,
          fields: (
            <>
              <Facts facts={kader} />
              <TextField
                label={COPY.kader.nummer}
                name="nummer"
                holds={5}
                kind="digits"
                isLocked={ended}
                value={draft.nummer}
                onChange={(nummer) => set("nummer", nummer)}
              />
              <Select
                label={COPY.kader.position}
                name="position"
                isLocked={ended}
                options={positions}
                value={draft.position}
                onChange={(position) => set("position", position ?? "")}
              />
              <Select
                label={COPY.kader.stufe}
                name="stufe"
                isLocked={ended}
                options={stufen}
                value={draft.stufe}
                onChange={(stufe) => set("stufe", stufe ?? "")}
              />
              <Select
                label={COPY.kader.rolle}
                name="rolle"
                isLocked={ended}
                options={rolleOptions(takenRollen)}
                value={draft.rolle}
                onChange={(rolle) => set("rolle", rolle ?? "")}
              />
            </>
          ),
        },
        {
          id: "einwilligung",
          title: WORDS.einwilligung,
          fields: <Facts facts={einwilligung} />,
        },
      ]}
    />
  );
}
