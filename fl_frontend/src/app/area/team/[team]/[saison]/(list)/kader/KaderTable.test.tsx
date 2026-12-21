// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { ListQueryScope } from "@/kit/ListTable";
import { renderUnderNext } from "@/test-support/nextContexts";

import { deregisterKaderRow, saveKaderRow } from "./kaderRowActs";
import { KaderTable } from "./KaderTable";

import type { FLKaderRow } from "@/core/generated/client/types";

vi.mock("./kaderRowActs", () => ({
  saveKaderRow: vi.fn(() => Promise.resolve({ ok: true, value: undefined })),
  deregisterKaderRow: vi.fn(() => Promise.resolve({ ok: true, value: undefined })),
}));

const TEAM = "6af32ed4205642a3fd5ee7e1";
const SAISON = "2027";

const row = (spieler_id: string, first_name: string, nummer: string | null, rolle: FLKaderRow["rolle"], version: number): FLKaderRow => ({
  spieler_id,
  first_name,
  last_name: "Bauer",
  nummer,
  nummer_double: false,
  position: "Abwehr",
  stufe: "Q2",
  rolle,
  is_nachnominiert: false,
  released_on: "2026-08-01",
  inactive_since: null,
  version,
});

// The read's order is by name; the page lists by shirt number, so a row's place on the page is not its place in the read.
const KADER = [row("64b000000000000000000001", "Anna", "11", "kapitaen", 3), row("64b000000000000000000002", "Ben", "4", null, 7)];

function drawn(kader = KADER) {
  return renderUnderNext(
    <ListQueryScope>
      <KaderTable
        head={{ nameLabel: COPY.shared.name, columns: [] }}
        read={{ allowed_stufen: ["Q1", "Q2"], kader_room: { size: kader.length, cap: 18 }, kader }}
        team={TEAM}
        saison={SAISON}
        rules={{}}
      />
    </ListQueryScope>,
  );
}

async function openRow(name: string) {
  // Found rather than got: the page stays hidden from the tree until a closing dialog has left.
  await userEvent.click(await screen.findByRole("button", { name }));
  return screen.findByRole("dialog");
}

// The harm: two pupils keep one shirt number until the match, since the save takes a shared number and no line but this
// one tells the team, whose whole squad waits for its release while it hands the numbers out.
it("names a shared shirt number on rows still waiting for the league's release", () => {
  drawn(KADER.map((one) => ({ ...one, nummer: "4", nummer_double: true, released_on: null })));

  expect(screen.getAllByText(COPY.kader.nummerDouble)).toHaveLength(2);
});

describe("the Kader's dialog", () => {
  // The harm: a save or an „Austragen“ landing on another player than the one whose row was pressed, the list being in
  // another order than the read, and nothing on the page saying which row the backend changed.
  it("sends its save and its „Austragen“ for the row pressed, on that row's version", async () => {
    drawn();
    const dialog = await openRow("Ben Bauer");
    expect(within(dialog).getByRole("heading").textContent).toBe("Ben Bauer");

    await userEvent.click(within(dialog).getByRole("button", { name: COPY.shared.verb.save }));
    const sent = vi.mocked(saveKaderRow).mock.calls[0]?.[0] as FormData;
    expect([sent.get("team_id"), sent.get("saison_id"), sent.get("spieler_id"), sent.get("version")]).toStrictEqual([
      TEAM,
      SAISON,
      "64b000000000000000000002",
      "7",
    ]);

    const again = await openRow("Ben Bauer");
    await userEvent.click(within(again).getByRole("button", { name: COPY.shared.verb.deregister }));
    const question = await screen.findByRole("alertdialog");
    await userEvent.click(within(question).getByRole("button", { name: COPY.shared.verb.deregister }));
    expect(vi.mocked(deregisterKaderRow)).toHaveBeenCalledWith({ team_id: TEAM, saison_id: SAISON, spieler_id: "64b000000000000000000002" });
  });
});
