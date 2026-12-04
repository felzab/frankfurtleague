// @vitest-environment jsdom
import { cleanup, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { renderUnderNext } from "@/test-support/nextContexts";

import { SaisonEditor } from "./SaisonEditor";

import type { SaisonValues } from "./saisonValues";

// The editor's server actions, as the client calls them: the save and the season's acts, none of which a case presses.
vi.mock("./saveSaison", () => ({ saveSaison: vi.fn() }));
vi.mock("./saisonActs", () => ({
  activateSaison: vi.fn(),
  deleteSpielplan: vi.fn(),
  drawSpielplan: vi.fn(),
  replaceTeam: vi.fn(),
  sendInvitations: vi.fn(),
  swapGruppen: vi.fn(),
}));

const WORDS = ADMIN_COPY.saison;

/** A season begun on 1 September, drawn, its rules the league's usual ones. */
const VALUES: SaisonValues = {
  start_date: "2027-09-01",
  end_date: "2028-06-30",
  "rules.win_points": "3",
  "rules.draw_points": "1",
  "rules.loss_points": "0",
  "rules.tiebreak_order": "tordifferenz",
  "rules.number_of_gruppen": "2",
  "rules.teams_per_gruppe": "4",
  "rules.qualifiers_per_gruppe": "2",
  "rules.max_kader_size": "12",
  "rules.allowed_stufen": [],
  "rules.forfeit_ergebnis.sieger_tore": "3",
  "rules.forfeit_ergebnis.verlierer_tore": "0",
  "bewerbung.start": null,
  "bewerbung.end": null,
  bewerbungPaused: false,
  "registrierung.end": null,
  registrierungPaused: false,
};

/** The editor of the site's own season, begun and drawn, a match of it played or none yet. */
function drawn(takenPlace: boolean) {
  renderUnderNext(
    <SaisonEditor
      saison="2027"
      title={COPY.shared.saisonName("2027")}
      chip={{ tone: "success", label: COPY.shared.state.confirmed }}
      record={{ id: "2027", version: 1, values: VALUES }}
      rules={{}}
      facts={{
        begun: true,
        takenPlace,
        isCurrent: true,
        siteShows: "2027",
        spielplan: { spieltage: 3, spiele: 12, drawnOn: "2027-08-20" },
        locked: {},
      }}
      shapes={[]}
      teams={[]}
      incoming={[]}
      links={{ head: { nameLabel: COPY.shared.facts.team, columns: [] }, rows: [], mailed: 0 }}
      holder="admin@example.org"
    />,
    { pathname: "/admin/saisons/2027/settings", params: { saison: "2027" } },
  );
}

/** Whether the editor draws a box by that title. */
const hasBox = (title: string) => screen.queryByRole("heading", { name: title }) !== null;

// The harm: a played match fixes the start for good, so both boxes would offer acts the season can never run again,
// and no journey looks for either box.
describe("the swap and the replacement", () => {
  it("are left out once a match has taken place", () => {
    drawn(false);
    expect([hasBox(WORDS.gruppentausch), hasBox(WORDS.replacement)]).toStrictEqual([true, true]);
    cleanup();

    drawn(true);
    expect([hasBox(WORDS.gruppentausch), hasBox(WORDS.replacement)]).toStrictEqual([false, false]);
  });
});
