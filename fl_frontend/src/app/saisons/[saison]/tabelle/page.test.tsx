// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { SERVER_COPY } from "@/core/serverCopy";
import { serveBackend } from "@/test-support/backend";
import { underNext } from "@/test-support/nextContexts";
import { doubleNextRequest } from "@/test-support/nextRequest";
import { drawnOnServer } from "@/test-support/server";

import type { FLSaisonFrameResponse, FLTabelleResponse, FLTabelleRow } from "@/core/generated/client/types";
import type { TabelleTableRow } from "@/kit/TabelleTable";

const STATISTIK = {
  count_cancelled_spiele: 0,
  count_played_spiele: 3,
  siege: 1,
  unentschieden: 1,
  siege_elfmeterschiessen: 0,
  niederlagen_elfmeterschiessen: 0,
  niederlagen: 1,
  tore_scored: 4,
  tore_conceded: 4,
  punkte: 4,
};

const row = (id: string, platz: number | null, austritt_type: FLTabelleRow["austritt_type"] = null): FLTabelleRow => ({
  id: id.repeat(24),
  name: `Schule ${id}`,
  shorthand: `${id}${id}${id}`.toUpperCase(),
  platz,
  austritt_type,
  logo_id: null,
  statistik: STATISTIK,
});

const FRAME = {
  saisons: [{ id: "2027", start_date: "2026-09-01", end_date: "2027-06-30", status: "active" }],
  active_saison_id: "2027",
  oldest_kept_saison_id: "2026",
} satisfies FLSaisonFrameResponse;

let tabelle: FLTabelleResponse | undefined;

serveBackend(({ method, path }) => {
  if (method !== "GET") return undefined;
  if (path === "/saisons/frame") return FRAME;
  return path === "/saisons/2027/tabelle" ? tabelle : undefined;
});
doubleNextRequest();

const { default: TabellePage } = await import("./page");

async function landed(gruppen: FLTabelleResponse["gruppen"], elfmeterschiessenInGruppenphase = false) {
  tabelle = {
    gruppen,
    qualifiers_per_gruppe: 2,
    points: elfmeterschiessenInGruppenphase
      ? { kind: "elfmeterschiessen", win_points: 3, elfmeterschiessen_win_points: 2, elfmeterschiessen_loss_points: 1, loss_points: 0 }
      : { kind: "unentschieden", win_points: 3, draw_points: 1, loss_points: 0 },
    tiebreak_order: "tordifferenz",
  };
  return drawnOnServer(
    underNext(
      <TabellePage
        params={Promise.resolve({ saison: "2027" })}
        searchParams={Promise.resolve({})}
      />,
      { pathname: "/saisons/2027/tabelle" },
    ),
  );
}

const platzOf = (page: HTMLElement, id: string) => page.querySelector(`tr[id="${id}"] td`)?.textContent ?? "";

async function barsOf(rows: FLTabelleRow[]): Promise<Record<string, TabelleTableRow["qualifies"]>> {
  const page = await landed({ A: rows });
  const { qualifies } = COPY.shared.saisonPages;
  return Object.fromEntries(
    rows.map(({ id }) => {
      const platzCell = platzOf(page, id);
      return [id, platzCell.includes(qualifies.settled) ? "settled" : platzCell.includes(qualifies.level) ? "level" : undefined];
    }),
  );
}

// The mark tells a visitor which clubs go on to the K.-o.-Runde, so one place off, or a level pair said as settled,
// names the wrong qualifiers with nothing failing, heard here as a screen reader hears it.
describe("the Tabelle's spoken qualification mark", () => {
  it("marks the places up to the qualifier count, and none below it", async () => {
    expect(await barsOf([row("a", 1), row("b", 2), row("c", 3), row("d", 4)])).toStrictEqual({
      ["a".repeat(24)]: "settled",
      ["b".repeat(24)]: "settled",
      ["c".repeat(24)]: undefined,
      ["d".repeat(24)]: undefined,
    });
  });

  it("marks a place level clubs share as level, the bracket seeding none of them yet", async () => {
    expect(await barsOf([row("a", 1), row("b", 2), row("c", 2), row("d", 4)])).toStrictEqual({
      ["a".repeat(24)]: "settled",
      ["b".repeat(24)]: "level",
      ["c".repeat(24)]: "level",
      ["d".repeat(24)]: undefined,
    });
  });

  it("marks no club that has left, the club below it staying unmarked", async () => {
    expect(await barsOf([row("a", 1), row("b", 2, "rueckzug"), row("c", 3)])).toStrictEqual({
      ["a".repeat(24)]: "settled",
      ["b".repeat(24)]: undefined,
      ["c".repeat(24)]: undefined,
    });
  });

  it("marks no club that holds no place", async () => {
    expect(await barsOf([row("a", 1), row("b", null), row("c", null)])).toStrictEqual({
      ["a".repeat(24)]: "settled",
      ["b".repeat(24)]: undefined,
      ["c".repeat(24)]: undefined,
    });
  });
});

// A place is shared only among the clubs of one group: judged across the groups, group B's own first place would make
// group A's sole first club read as level.
describe("the Tabelle's groups", () => {
  it("judges a shared place within its own group", async () => {
    const page = await landed({ A: [row("a", 1), row("b", 2), row("c", 2)], B: [row("d", 1), row("e", 3)] });

    expect(platzOf(page, "a".repeat(24))).toContain(COPY.shared.saisonPages.qualifies.settled);
    expect(platzOf(page, "d".repeat(24))).toContain(COPY.shared.saisonPages.qualifies.settled);
    expect(platzOf(page, "b".repeat(24))).toContain(COPY.shared.saisonPages.qualifies.level);
  });
});

// The harm: a past season's table losing its draws, or a shoot-out's win counted under its loss.
describe("the Tabelle's counts", () => {
  const { column } = SERVER_COPY.saison;
  const counted = {
    ...row("a", 1),
    statistik: { ...STATISTIK, siege: 5, unentschieden: 4, siege_elfmeterschiessen: 3, niederlagen_elfmeterschiessen: 1, niederlagen: 2 },
  };

  it("name the goals scored before those conceded, their difference and the points", async () => {
    const figures = { ...row("a", 1), statistik: { ...STATISTIK, count_played_spiele: 3, tore_scored: 7, tore_conceded: 2, punkte: 6 } };
    const page = await landed({ A: [figures] });
    const cells = [...page.querySelectorAll("tbody td")].map((cell) => cell.textContent);
    const after = [...page.querySelectorAll("thead th")].findIndex((head) => head.textContent === COPY.shared.tore);
    expect(cells.slice(after, after + 3)).toStrictEqual(["7:2", "+5", "6"]);
  });

  /** The row's figure under each head between the matches played and the goals. */
  async function countsOf(elfmeterschiessenInGruppenphase: boolean) {
    const page = await landed({ A: [counted] }, elfmeterschiessenInGruppenphase);
    const cells = [...page.querySelectorAll("tbody td")].map((cell) => cell.textContent);
    const heads = [...page.querySelectorAll("thead th")].map((head, index) => [head.textContent, cells[index]]);
    return heads.slice(
      3,
      heads.findIndex(([head]) => head === COPY.shared.tore),
    );
  }

  it("are the wins, draws and losses where a group draw stands, a phone's one column after them", async () => {
    expect(await countsOf(false)).toStrictEqual([
      [column.siege, "5"],
      [column.unentschieden, "4"],
      [column.niederlagen, "2"],
      [column.record, "5-4-2"],
    ]);
  });

  it("tell a shoot-out's wins and losses apart where the season's group phase plays one, with no other column", async () => {
    expect(await countsOf(true)).toStrictEqual([
      [column.siege, "5"],
      [column.siegeElfmeterschiessen, "3"],
      [column.niederlagenElfmeterschiessen, "1"],
      [column.niederlagen, "2"],
    ]);
  });
});
