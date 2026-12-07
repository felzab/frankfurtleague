import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { refusal, serveBackend } from "@/test-support/backend";
import { posted } from "@/test-support/posted";
import { signedInRequest } from "@/test-support/session";

import type { FLRefusedField } from "@/core/generated/client/types";

const TEAM = "6af32ed4205642a3fd5ee7e1";
const SAISON = "2027";
const SPIELER = "64b000000000000000000002";

/** The squad row's endpoint, which names the player first, then the team and the season. */
const ROW = `/spieler/${SPIELER}/teams/${TEAM}/saisons/${SAISON}`;

// The row's endpoint alone answers, as the backend's 204 does: a request sent anywhere else fails the case.
const backend = serveBackend(({ method, path }) =>
  path === ROW && (method === "PATCH" || method === "DELETE") ? new Response(null, { status: 204 }) : undefined,
);
// A school's contact, whose record the backend authorises.
signedInRequest({ email: "ansprechperson@example.org" });

const { deregisterKaderRow, saveKaderRow } = await import("./kaderRowActs");

const IDS = { team_id: TEAM, saison_id: SAISON, spieler_id: SPIELER };
const ROW_BOXES = { ...IDS, nummer: "14", position: "Abwehr", stufe: "Q2", rolle: "", version: "7" };

describe("the Kader's row acts", () => {
  // The harm: the three ids are strings, so a call passing them in another order than the client's passes `tsc`, and
  // every save and „Austragen“ goes to an endpoint the backend does not serve, with no journey pressing either.
  it("send the save and the „Austragen“ to the pressed row's endpoint", async () => {
    expect(await saveKaderRow(posted(ROW_BOXES))).toStrictEqual({ ok: true, value: undefined });
    expect(await deregisterKaderRow(IDS)).toStrictEqual({ ok: true, value: undefined });
    expect(backend.sent.map(({ method, path }) => `${method} ${path}`)).toStrictEqual([`PATCH ${ROW}`, `DELETE ${ROW}`]);
  });

  // The harm: a fault on a box the lane does not declare reads the stale-page line, which no reload repairs.
  it("place a refused number's range on its box", async () => {
    const outside: FLRefusedField = { kind: "kader_nummer_outside_range", path: ["nummer"], ctx: { min: 1, max: 30 }, in: "body" };
    backend.answerWith(() => refusal("kader_nummer_outside_range", { fields: [outside] }));

    expect(await saveKaderRow(posted({ ...ROW_BOXES, nummer: "31" }))).toMatchObject({
      ok: false,
      fieldErrors: { nummer: COPY.shared.field.between(1, 30) },
    });
  });
});
