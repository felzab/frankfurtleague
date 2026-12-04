import { assert, beforeEach, describe, expect, it } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

import type { FLSaisonAdminResponse, FLSpielRecipientsResponse } from "@/core/generated/client/types";

const SAISON = "2027";
const PAIR = { team1_id: "65a000000000000000000001", team2_id: "65a000000000000000000002" };
const INCOMING_ID = "65a000000000000000000003";

const SWAP = `/saisons/${SAISON}/gruppen/swap`;
const REPLACE = `/teams/${PAIR.team1_id}/saisons/${SAISON}/replace`;

/** Whom the rewritten fixtures would mail, as the dry run names them. */
const held = { recipients: [] as FLSpielRecipientsResponse["recipients"] };

/** The season editor's read, holding only what the replacement's question names. */
const SEASON_READ: Pick<FLSaisonAdminResponse, "teams" | "incoming_teams"> = {
  teams: [{ team_id: PAIR.team1_id, name: "Ahorn-Schule", shorthand: "AHS", gruppe: "A", austritt: null }],
  incoming_teams: [{ id: INCOMING_ID, name: "Birken-Gymnasium", shorthand: "BIG" }],
};

const backend = serveBackend(({ method, path, search }) => {
  if (method === "GET" && path === `/saisons/${SAISON}`) return SEASON_READ;
  if (method !== "POST" || (path !== SWAP && path !== REPLACE)) return undefined;
  return search.get("dry_run") === "true" ? { recipients: held.recipients } : new Response(null, { status: 204 });
});
signedInRequest();

const { replaceTeam, swapGruppen } = await import("./saisonActs");

/** The writes sent to `path`, a dry run apart. */
const written = (path: string) => backend.sent.filter((sent) => sent.path === path && sent.search.get("dry_run") !== "true").length;
const swapsWritten = () => written(SWAP);

beforeEach(() => {
  held.recipients = [];
});

describe("the group swap's question", () => {
  // The harm: a club and a referee mailed that their fixtures moved, with no question naming them before the press.
  it("asks before a swap that mails, naming whom, and swaps once that question is confirmed", async () => {
    held.recipients = [
      { kind: "schiedsrichter", name: "Lena Brandt", schiedsrichter_id: "65a0000000000000000000a1" },
      { kind: "team", name: "Ahorn-Schule", team_id: PAIR.team1_id },
    ];

    const asked = await swapGruppen({ saison_id: SAISON, ...PAIR });
    assert(!asked.ok && asked.ask !== undefined, "the swap ran without its question");
    expect(asked.ask.facts).toStrictEqual([{ label: ADMIN_COPY.facts.mailTo, value: { record: "Ahorn-Schule und Lena Brandt" } }]);
    expect(swapsWritten()).toBe(0);

    expect(await swapGruppen({ saison_id: SAISON, ...PAIR, confirm: asked.ask.confirm })).toStrictEqual({ ok: true, value: undefined });
    expect(swapsWritten()).toBe(1);
  });

  it("swaps at once where the dry run names nobody", async () => {
    expect(await swapGruppen({ saison_id: SAISON, ...PAIR })).toStrictEqual({ ok: true, value: undefined });
    expect(swapsWritten()).toBe(1);
  });
});

describe("the replacement's question", () => {
  // The harm: the parties of the moved fixtures mailed with no question naming them before the press.
  it("names whom the moved fixtures mail, and replaces once that question is confirmed", async () => {
    held.recipients = [{ kind: "schiedsrichter", name: "Lena Brandt", schiedsrichter_id: "65a0000000000000000000a1" }];
    const press = { saison_id: SAISON, team_id: PAIR.team1_id, incoming_team_id: INCOMING_ID };

    const asked = await replaceTeam(press);
    assert(!asked.ok && asked.ask !== undefined, "the replacement ran without its question");
    expect(asked.ask.facts).toStrictEqual([{ label: ADMIN_COPY.facts.mailTo, value: { record: "Lena Brandt" } }]);
    expect(written(REPLACE)).toBe(0);

    expect(await replaceTeam({ ...press, confirm: asked.ask.confirm })).toStrictEqual({ ok: true, value: undefined });
    expect(written(REPLACE)).toBe(1);
  });
});
