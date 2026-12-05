"use client";

import { COPY } from "@/core/copy/shared";
import { positionOptions, rolleOptions, stufeOptions } from "@/features/spieler/options";
import { personName } from "@/features/spieler/spielerName";
import { Dialog } from "@/kit/Dialog";
import { Select } from "@/kit/Select";
import { TextField } from "@/kit/TextField";

import { deregisterKaderRow, saveKaderRow } from "./kaderRowActs";

import type { BoxRules } from "@/core/boxRules";
import type { FLKaderRow, FLSpielerRolle, FLSpielerStufe } from "@/core/generated/client/types";
import type { HeldOpen } from "@/kit/useOpenUntilHidden";

const WORDS = COPY.kader;

/** A role another live row holds stands locked, while the row's own stays open so that its holder may give it up. */
export function KaderRowDialog({
  row,
  team,
  saison,
  allowedStufen,
  takenRollen,
  rules,
  open,
}: {
  row: FLKaderRow;
  team: string;
  saison: string;
  allowedStufen: readonly FLSpielerStufe[];
  takenRollen: readonly FLSpielerRolle[];
  rules: BoxRules;
  open: HeldOpen;
}) {
  const name = personName(row);
  const where = { team_id: team, saison_id: saison, spieler_id: row.spieler_id };

  return (
    <Dialog
      title={{ record: name }}
      act={{ verb: "save" }}
      run={saveKaderRow}
      rules={rules}
      carry={{ ...where, version: String(row.version) }}
      open={open}
      danger={{
        name: COPY.shared.withObject(WORDS.fromKader, "deregister"),
        confirm: {
          verb: "deregister",
          subject: COPY.shared.spieler,
          consequence: WORDS.deregisterConsequence,
          facts: [{ label: COPY.shared.name, value: { record: name } }],
          tone: "danger",
          onConfirm: () => deregisterKaderRow(where),
        },
      }}>
      <TextField
        label={WORDS.nummer}
        name="nummer"
        holds={5}
        kind="digits"
        defaultValue={row.nummer ?? ""}
      />
      <Select
        label={WORDS.position}
        name="position"
        options={positionOptions()}
        defaultValue={row.position ?? ""}
      />
      <Select
        label={WORDS.stufe}
        name="stufe"
        options={stufeOptions(allowedStufen, row.stufe)}
        defaultValue={row.stufe ?? ""}
      />
      <Select
        label={WORDS.rolle}
        name="rolle"
        options={rolleOptions(takenRollen)}
        defaultValue={row.rolle ?? ""}
      />
    </Dialog>
  );
}
