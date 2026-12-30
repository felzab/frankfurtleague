import { describe, expect, it, test } from "vitest";

import { COPY } from "@/core/copy/shared";
import { dayOf } from "@/core/format";
import { SERVER_COPY } from "@/core/serverCopy";
import { EXPIRED_CHIP } from "@/kit/stateChips";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";
import { SPIEL } from "@/test-support/spielFixtures";

import type { FLOverviewCard, FLOverviewParty, FLSaisonOverviewResponse, FLSpielJoinedAdmin } from "@/core/generated/client/types";
import type { CardActRowProps } from "@/kit/Card";
import type { ReactElement } from "react";

const DATED = { ...SPIEL, date: "2026-11-14", time: "16:00:00", spiel_nr: 3, version: 3 } satisfies FLSpielJoinedAdmin;

let served: FLSaisonOverviewResponse = { cards: [], bewerbungen_saison_id: "2027" };

serveBackend(({ method, path }) => (method === "GET" && path === "/saisons/2027/overview" ? served : undefined));
signedInRequest();

const { AdminOverview } = await import("./AdminOverview");

/** The first row of one card, as the page hands it to the kit. */
async function firstRowOf(card: FLOverviewCard) {
  served = { cards: [card], bewerbungen_saison_id: "2027" };
  const page = (await AdminOverview({ saison: "2027" })) as ReactElement<{
    children: ReactElement<{ cards: ReadonlyArray<{ rows: ReadonlyArray<CardActRowProps> }> }>;
  }>;
  return page.props.children.props.cards[0]?.rows[0];
}

/**
 * A party owing its answer, the day it is due by, a club its deadline and a referee the fixture's day, and the day it
 * lapsed on, `null` while it may still answer; a club whose request was never mailed where `asked` is false.
 */
const party = (kind: "team" | "schiedsrichter", lapsed_on: string | null, asked = true): FLOverviewParty => ({
  spielbestaetigung_id: kind === "team" ? "64b0000000000000000000a1" : "64b0000000000000000000a2",
  party: kind === "team" ? { kind, team_id: "64b000000000000000000003" } : { kind, schiedsrichter_id: "64b000000000000000000005" },
  name: kind === "team" ? "Ahorn" : "Kiefer",
  asked_at: asked ? "2026-11-03" : null,
  due_by: kind === "team" ? "2026-11-10" : "2026-11-14",
  lapsed_on,
});

// The harm: a row naming the wrong party, or dating its answer by a deadline that never bound it, has the league chase
// the wrong party on the wrong day.
describe("the overview's row of a fixture owing answers", () => {
  it.each([
    {
      reads: "due, a club and its referee owing on their own days",
      kind: "spielbestaetigung_due" as const,
      parties: [party("schiedsrichter", null), party("team", null)],
      line: SERVER_COPY.saison.labelled({ record: "Ahorn" }, COPY.shared.answerBy(dayOf("2026-11-10"))),
    },
    {
      reads: "overdue",
      kind: "spielbestaetigung_overdue" as const,
      parties: [party("schiedsrichter", null), party("team", "2026-11-10")],
      chip: EXPIRED_CHIP,
      line: SERVER_COPY.saison.labelled({ record: "Ahorn" }, COPY.shared.answerBy(dayOf("2026-11-10"))),
    },
    {
      reads: "overdue, its club never asked",
      kind: "spielbestaetigung_overdue" as const,
      parties: [party("schiedsrichter", null), party("team", "2026-11-10", false)],
      chip: { tone: "warn", label: COPY.template.open },
      line: SERVER_COPY.saison.labelled({ record: "Ahorn" }, SERVER_COPY.overview.notAsked),
    },
  ])("says who owes the answer and when, $reads", async ({ kind, parties, chip, line }) => {
    const row = await firstRowOf({ card: "due", rows: [{ kind, spiel: DATED, parties }] });
    expect({ chip: row?.chip, line: row?.line }).toStrictEqual({ chip, line });
  });
});

// The harm: without its day, next week's match without a referee reads like one in spring and is passed over.
test("a match lacking something is named with its day", async () => {
  const row = await firstRowOf({ card: "dates", rows: [{ kind: "schiedsrichter_missing", spiel: DATED }] });
  expect(row?.line).toBe("14.11.2026 · Schiedsrichter fehlt");
});
