import { describe, expect, it, test } from "vitest";

import { COPY } from "@/core/copy/shared";
import { dayOf } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { EXPIRED_CHIP } from "@/kit/stateChips";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

import type { FLOverviewCard, FLOverviewParty, FLSaisonOverviewResponse, FLSpielJoinedAdmin } from "@/core/generated/client/types";
import type { CardActRowProps } from "@/kit/Card";
import type { ReactElement } from "react";

const SPIEL: FLSpielJoinedAdmin = {
  id: "64b000000000000000000001",
  spieltag_id: "64b000000000000000000002",
  team1: { team_id: "64b000000000000000000003", name: "Ahorn", shorthand: "AHO", gruppe: "A", logo_id: null, exited: null, tore: null },
  team2: { team_id: "64b000000000000000000004", name: "Eiche", shorthand: "EIC", gruppe: "A", logo_id: null, exited: null, tore: null },
  team1_quelle: null,
  team2_quelle: null,
  date: "2026-11-14",
  time: "16:00:00",
  spielort: null,
  schiedsrichter: null,
  ergebnis: null,
  elfmeterschiessen: null,
  spiel_nr: 3,
  sonderereignis: null,
  saison_phase: "gruppenphase",
  saison_id: "2027",
  ansetzung_confirmed: null,
  for_third_place: false,
  version: 3,
};

let served: FLSaisonOverviewResponse = { cards: [], bewerbungen_saison_id: "2027" };

serveBackend(({ method, path }) => (method === "GET" && path === "/saisons/2027/overview" ? served : undefined));
signedInRequest();

const { AdminOverview } = await import("./AdminOverview");

/** The first row of one card, as the page hands it to the kit. */
async function firstRowOf(card: FLOverviewCard) {
  served = { cards: [card], bewerbungen_saison_id: "2027" };
  const page = AdminOverview({ saison: Promise.resolve("2027") }) as ReactElement<{
    list: { content: Promise<{ cards: ReadonlyArray<{ rows: ReadonlyArray<CardActRowProps> }> }> };
  }>;
  const { cards } = await page.props.list.content;
  return cards[0]?.rows[0];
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
      reads: "due, its referee alone owing",
      kind: "spielbestaetigung_due" as const,
      parties: [party("schiedsrichter", null)],
      line: SERVER_COPY.saison.labelled({ record: "Kiefer" }, COPY.shared.answerBy(dayOf("2026-11-14"))),
    },
    {
      reads: "due, a club never asked",
      kind: "spielbestaetigung_due" as const,
      parties: [party("team", null, false), party("schiedsrichter", null)],
      line: SERVER_COPY.saison.labelled({ record: "Ahorn" }, SERVER_COPY.overview.notAsked),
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
    const row = await firstRowOf({ card: "due", rows: [{ kind, spiel: SPIEL, parties }] });
    expect({ chip: row?.chip, line: row?.line }).toStrictEqual({ chip, line });
  });
});

// The harm: without its day, next week's match without a referee reads like one in spring and is passed over.
test("a match lacking something is named with its day", async () => {
  const row = await firstRowOf({ card: "dates", rows: [{ kind: "schiedsrichter_missing", spiel: SPIEL }] });
  expect(row?.line).toBe("14.11.2026 · Schiedsrichter fehlt");
});

// The harm: a club nobody can reach is asked about no match, and a row naming no club or leading elsewhere leaves it so.
test("a club without a confirmed contact person leads to its own page", async () => {
  const team_id = "64b000000000000000000003";
  const row = await firstRowOf({ card: "dates", rows: [{ kind: "kontakt_missing", team_id, name: "Ahorn" }] });
  expect(row).toMatchObject({
    href: ROUTES.adminTeam.path("2027", team_id),
    name: { record: "Ahorn" },
    line: "Keine bestätigte Adresse",
  });
});

// The harm: a squad nobody releases keeps its pupils out of every line-up, and a row leading elsewhere leaves it so.
test("a club whose squad waits for its release leads to its own page", async () => {
  const team_id = "64b000000000000000000003";
  const row = await firstRowOf({ card: "dates", rows: [{ kind: "kader_waiting", team_id, name: "Ahorn" }] });
  expect(row).toMatchObject({
    href: ROUTES.adminTeam.path("2027", team_id),
    name: { record: "Ahorn" },
    line: COPY.shared.state.notReleased,
  });
});
