// @vitest-environment jsdom
import { getDefaultNormalizer, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { saisonChipOf } from "@/features/saisons/saisonChipOf";
import { renderUnderNext } from "@/test-support/nextContexts";

import { replaceTeam, swapGruppen } from "./saisonActs";
import { SaisonEditor } from "./SaisonEditor";
import { saveSaison } from "./saveSaison";

import type { NextContexts } from "@/test-support/nextContexts";
import type { SaisonFacts, SaisonTeam } from "./SaisonEditor";
import type { SaisonValues } from "./saisonValues";

// The editor's server actions, as the client calls them.
vi.mock("./saisonActs", () => ({
  activateSaison: vi.fn(),
  deleteSpielplan: vi.fn(),
  drawSpielplan: vi.fn(),
  replaceTeam: vi.fn(),
  sendInvitations: vi.fn(),
  swapGruppen: vi.fn(),
}));
vi.mock("./saveSaison", () => ({ saveSaison: vi.fn() }));

const WORDS = ADMIN_COPY.saison;
const SAISON = "2027";
const AT_ADDRESS: NextContexts = { pathname: `/admin/saisons/${SAISON}/settings`, params: { saison: SAISON } };

const AHORN: SaisonTeam = { id: "64b000000000000000000001", name: "Ahorn", gruppe: "A", trikotFarbe: "rot", departed: false };
const EICHE: SaisonTeam = { id: "64b000000000000000000002", name: "Eiche", gruppe: "B", trikotFarbe: "blau", departed: false };
const BEWERBUNG = "64b000000000000000000003";

const VALUES: SaisonValues = {
  start_date: "2027-09-01",
  end_date: "2028-06-30",
  "rules.points.kind": "unentschieden",
  "rules.points.win_points": "3",
  "rules.points.draw_points": "1",
  "rules.points.elfmeterschiessen_win_points": "",
  "rules.points.elfmeterschiessen_loss_points": "",
  "rules.points.loss_points": "0",
  "rules.tiebreak_order": "tordifferenz",
  "rules.number_of_gruppen": "2",
  "rules.teams_per_gruppe": "4",
  "rules.qualifiers_per_gruppe": "2",
  "rules.max_kader_size": "20",
  "rules.allowed_stufen": [],
  "rules.forfeit_ergebnis.sieger_tore": "3",
  "rules.forfeit_ergebnis.verlierer_tore": "0",
  "bewerbung.start": null,
  "bewerbung.end": null,
  bewerbungPaused: false,
  "registrierung.end": null,
  registrierungPaused: false,
};

/** A season not yet begun, two clubs in it and a known school's application wishing for green. */
const editorOf = (values: SaisonValues, version = 1, mailed = 0, isCurrent = true, spielplan: SaisonFacts["spielplan"] = null) => (
  <SaisonEditor
    saison={SAISON}
    title={COPY.shared.saisonName(SAISON)}
    chip={saisonChipOf({ begun: false, decided: false })}
    record={{ id: SAISON, version, values }}
    rules={{}}
    facts={{ begun: false, takenPlace: false, isCurrent, today: "2027-08-01", siteShows: SAISON, spielplan, locked: {} }}
    shapes={[]}
    teams={[AHORN, EICHE]}
    incoming={[{ id: BEWERBUNG, name: "Linde", bewerbung: { version: 2, newSchool: false, wish: "gruen" } }]}
    codeRule={{}}
    links={{ head: { nameLabel: COPY.page.teams, columns: [] }, rows: [], mailed }}
    holder={`/admin/saisons/${SAISON}/settings`}
  />
);
const editor = editorOf(VALUES);

async function choose(label: string, name: string) {
  const box = screen.getByRole("combobox", { name: new RegExp(label) });
  await userEvent.clear(box);
  await userEvent.type(box, name);
  await userEvent.click(screen.getByRole("option", { name: new RegExp(name) }));
}

// The harm: the grounds and referees booked by hand go with the Spielplan, and the question never said so.
describe("the Spielplan's deletion", () => {
  const drawn = (booked: number) => editorOf(VALUES, 1, 0, false, { spieltage: 3, spiele: 12, booked, drawnOn: "2027-08-01" });
  const askedOver = async (booked: number) => {
    const { unmount } = renderUnderNext(drawn(booked), AT_ADDRESS);
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.delete }));
    const label = within(screen.getByRole("alertdialog")).queryByText(WORDS.spieleBooked);
    const count = label?.nextElementSibling?.textContent ?? null;
    unmount();
    return count;
  };

  it("names how many matches lose a booking, and nothing of bookings where none stands", async () => {
    expect([await askedOver(5), await askedOver(0)]).toStrictEqual(["5", null]);
  });
});

// The harm: a box bound to another worth than its label names, or a typed value lost on a flip, would store points the
// administrator never saw; a value typed into a box the switch then hid, counted as a change, would make a save of
// nothing raise the season's version and turn another open editor's save stale; a revealed box left empty makes the
// organiser look up a worth the league has a usual one for, and a default over a stored worth changes it unasked.
describe("the points' switch", () => {
  const box = (label: string) => screen.getByRole("textbox", { name: label });
  const absent = (label: string) => expect(screen.queryByRole("textbox", { name: label })).toBeNull();
  const pending = (count: number) =>
    screen.queryByText(COPY.template.changesPending(count), { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) });

  it("reveals the draw's box or the shoot-out's two under the win and the loss, counts no hidden box, and keeps what was typed", async () => {
    renderUnderNext(editor, AT_ADDRESS);
    const without = screen.getByRole("switch", { name: WORDS.ohneUnentschieden });
    // The points' controls in the order they stand, each by the field it binds.
    const order = () => Array.from(screen.getByRole("group", { name: COPY.shared.punkte }).querySelectorAll("input"), (input) => input.name);

    expect(without).toHaveProperty("checked", false);
    expect(order()).toEqual(["rules.points.win_points", "rules.points.loss_points", "rules.points.kind", "rules.points.draw_points"]);
    expect(box(WORDS.drawPoints)).toHaveProperty("value", "1");
    absent(COPY.spielplan.siegElfmeterschiessen);

    await userEvent.click(without);
    expect(without).toHaveProperty("checked", true);
    expect(order()).toEqual([
      "rules.points.win_points",
      "rules.points.loss_points",
      "rules.points.kind",
      "rules.points.elfmeterschiessen_win_points",
      "rules.points.elfmeterschiessen_loss_points",
    ]);
    absent(WORDS.drawPoints);
    // A season with draws holds no shoot-out's worths, so both boxes start at their defaults.
    expect(box(COPY.spielplan.siegElfmeterschiessen)).toHaveProperty("value", "2");
    expect(box(COPY.spielplan.niederlageElfmeterschiessen)).toHaveProperty("value", "1");
    await userEvent.clear(box(COPY.spielplan.siegElfmeterschiessen));
    await userEvent.type(box(COPY.spielplan.siegElfmeterschiessen), "3");

    await userEvent.click(without);
    absent(COPY.spielplan.siegElfmeterschiessen);
    expect(box(WORDS.drawPoints)).toHaveProperty("value", "1");
    // Back as stored, the hidden boxes' typing and defaults are no change.
    expect(pending(1)).toBeNull();
    await userEvent.click(without);
    // What was typed comes back over the default.
    expect(box(COPY.spielplan.siegElfmeterschiessen)).toHaveProperty("value", "3");
    // The switch and the shoot-out's two boxes, each differing from the stored season.
    expect(pending(3)).toBeTruthy();
  });

  it("reveals the draw's box at its default for a season of shoot-outs, and the stored worths again on the flip back", async () => {
    renderUnderNext(
      editorOf({
        ...VALUES,
        "rules.points.kind": "elfmeterschiessen",
        "rules.points.win_points": "4",
        "rules.points.draw_points": "",
        "rules.points.elfmeterschiessen_win_points": "3",
        "rules.points.elfmeterschiessen_loss_points": "2",
      }),
      AT_ADDRESS,
    );
    const without = screen.getByRole("switch", { name: WORDS.ohneUnentschieden });

    await userEvent.click(without);
    expect(box(WORDS.drawPoints)).toHaveProperty("value", "1");
    // The switch and the draw's box.
    expect(pending(2)).toBeTruthy();

    await userEvent.click(without);
    // Worths the stored season holds, not the defaults, and so no change.
    expect(box(COPY.spielplan.siegElfmeterschiessen)).toHaveProperty("value", "3");
    expect(box(COPY.spielplan.niederlageElfmeterschiessen)).toHaveProperty("value", "2");
    expect(pending(1)).toBeNull();
  });

  // The harm: the bar counts boxes nobody can see, the page warns of unsaved work on leaving, and a second press raises
  // the season's version with no field moved.
  it("settles a save that changes the kind, though the season served back holds none of the hidden kind's worths", async () => {
    vi.mocked(saveSaison).mockResolvedValue({ ok: true, value: 2 });
    const { rerender } = renderUnderNext(editor, AT_ADDRESS);

    await userEvent.click(screen.getByRole("switch", { name: WORDS.ohneUnentschieden }));
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.save }));
    await waitFor(() => expect(saveSaison).toHaveBeenCalledOnce());
    // The page serves the season the save stored, whose draw now has no worth.
    rerender(
      editorOf(
        {
          ...VALUES,
          "rules.points.kind": "elfmeterschiessen",
          "rules.points.draw_points": "",
          "rules.points.elfmeterschiessen_win_points": "2",
          "rules.points.elfmeterschiessen_loss_points": "1",
        },
        2,
      ),
    );

    expect(await screen.findByText(COPY.shared.saved)).toBeTruthy();
  });
});

// The harm: a colour picked because it leaves with one outgoing club stays picked once another is chosen, though a club
// still in the season holds it, and the save is refused with the false „Die Seite ist nicht mehr aktuell.“
describe("the replacement's colour", () => {
  it("returns to the free wish once the outgoing club changes", async () => {
    vi.mocked(replaceTeam).mockResolvedValue({ ok: true, value: undefined });
    renderUnderNext(editor, AT_ADDRESS);

    await choose(WORDS.outgoing, AHORN.name);
    await choose(WORDS.incoming, "Linde");
    // Ahorn's red leaves with it, so it is offered and picked.
    await userEvent.click(screen.getByRole("button", { name: new RegExp(COPY.team.trikotFarbe) }));
    await userEvent.click(screen.getByRole("option", { name: COPY.team.trikotFarbeName.rot }));
    await choose(WORDS.outgoing, EICHE.name);

    await userEvent.click(screen.getByRole("button", { name: COPY.shared.withObject(COPY.shared.facts.team, "replace") }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: COPY.shared.verb.replace }));
    await waitFor(() =>
      expect(replaceTeam).toHaveBeenCalledWith({
        saison_id: SAISON,
        team_id: EICHE.id,
        bewerbung_id: BEWERBUNG,
        version: 2,
        trikot_farbe: "gruen",
      }),
    );
  });
});

// The harm: the two clubs still chosen after the swap, a second press swaps them back, and the toast says done both times.
describe("the groups' swap", () => {
  it("empties both clubs once it is done, its button locked again", async () => {
    vi.mocked(swapGruppen).mockResolvedValue({ ok: true, value: undefined });
    renderUnderNext(editor, AT_ADDRESS);
    const swap = { name: COPY.shared.withObject(WORDS.gruppen, "swap") };

    await choose(COPY.shared.teamPair.team1, AHORN.name);
    await choose(COPY.shared.teamPair.team2, EICHE.name);
    await userEvent.click(screen.getByRole("button", swap));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: COPY.shared.verb.swap }));

    expect(await screen.findByRole("button", { ...swap, description: ADMIN_COPY.bothTeamsLocked })).toBeTruthy();
    expect(swapGruppen).toHaveBeenCalledOnce();
    for (const label of [COPY.shared.teamPair.team1, COPY.shared.teamPair.team2])
      expect(screen.getByRole("combobox", { name: new RegExp(label) })).toHaveProperty("value", "");
  });
});

// The harm: a press while the season takes no registration mails every club a link that opens on a closed page.
describe("the registration links' send", () => {
  const send = { name: COPY.shared.withObject(WORDS.invitations, "send") };
  const END = "2027-08-15";

  it("is locked while the season takes no registration", () => {
    renderUnderNext(editorOf({ ...VALUES, "registrierung.end": END, registrierungPaused: true }, 1, 1), AT_ADDRESS);

    expect(screen.getByRole("button", { ...send, description: WORDS.registrierungPaused }).getAttribute("aria-disabled")).toBe("true");
  });

  it("is open in an active season whose registration runs", () => {
    renderUnderNext(editorOf({ ...VALUES, "registrierung.end": END }, 1, 1), AT_ADDRESS);

    expect(screen.getByRole("button", send).getAttribute("aria-disabled")).not.toBe("true");
  });
});
