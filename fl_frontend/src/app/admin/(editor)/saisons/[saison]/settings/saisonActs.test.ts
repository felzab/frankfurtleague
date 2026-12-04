import { assert, beforeEach, describe, expect, it } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

import type { FLSpielRecipientsResponse } from "@/core/generated/client/types";

const SAISON = "2027";
const PAIR = { team1_id: "65a000000000000000000001", team2_id: "65a000000000000000000002" };

/** Whom the swap's rewritten fixtures would mail, as the dry run names them. */
const held = { recipients: [] as FLSpielRecipientsResponse["recipients"] };

const backend = serveBackend(({ method, path, search }) => {
  if (method !== "POST" || path !== `/saisons/${SAISON}/gruppen/swap`) return undefined;
  return search.get("dry_run") === "true" ? { recipients: held.recipients } : new Response(null, { status: 204 });
});
signedInRequest();

const { swapGruppen } = await import("./saisonActs");

/** The swap's writes, a dry run apart. */
const swapsWritten = () => backend.sent.filter(({ search }) => search.get("dry_run") !== "true").length;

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
