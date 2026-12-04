"use server";

import { z } from "zod";

import { action, blankIsNull, numberBox } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { spielerDeleteKaderRow, spielerPatchKaderRow } from "@/core/generated/client/sdk";
import { SpielerDeleteKaderRowParams, SpielerPatchKaderRowBody, SpielerPatchKaderRowParams } from "@/core/generated/zod/inputs";

const { shape } = SpielerPatchKaderRowBody;

/**
 * The write replaces all four values, so each is posted as it stands, an empty box as none, and a role another row
 * took since the page was read is refused on the role's box.
 */
export const saveKaderRow = action({
  lane: "person",
  claim: "record",
  name: "saveKaderRow",
  input: z.object({
    ...SpielerPatchKaderRowParams.shape,
    nummer: blankIsNull(shape.nummer),
    position: blankIsNull(shape.position),
    stufe: blankIsNull(shape.stufe),
    rolle: blankIsNull(shape.rolle),
    version: numberBox(shape.version),
  }),
  boxes: ["rolle"],
  examples: { nummer: COPY.shared.field.exampleDigits },
  run: async ({ team_id, saison_id, spieler_id, ...row }) => {
    await spielerPatchKaderRow(team_id, saison_id, spieler_id, row);
    return { ok: true, value: undefined };
  },
});

export const deregisterKaderRow = action({
  lane: "person",
  claim: "record",
  name: "deregisterKaderRow",
  input: z.object(SpielerDeleteKaderRowParams.shape),
  run: async ({ team_id, saison_id, spieler_id }) => {
    await spielerDeleteKaderRow(team_id, saison_id, spieler_id);
    return { ok: true, value: undefined };
  },
});
