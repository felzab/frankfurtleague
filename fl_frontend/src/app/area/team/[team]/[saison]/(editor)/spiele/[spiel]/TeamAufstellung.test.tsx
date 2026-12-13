// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { lineOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { AUFSTELLUNG_WORDS } from "@/features/aufstellungen/spieler";
import { renderUnderNext } from "@/test-support/nextContexts";

import { TeamAufstellung } from "./TeamAufstellung";

import type { AufstellungSpieler } from "@/kit/Aufstellung";
import type { NextContexts } from "@/test-support/nextContexts";

const TEAM = "6890a1b2c3d4e5f607250011";
const SPIEL = "6890a1b2c3d4e5f607250021";

const state = vi.hoisted(() => ({ sent: [] as unknown[] }));

const AT_ADDRESS: NextContexts = { pathname: "/area/team/aho/2027/spiele/spiel", params: {} };
vi.mock("./saveAufstellung", () => ({
  saveAufstellung: async (input: unknown) => {
    state.sent.push(input);
    return { ok: true, value: 4 };
  },
}));

const spieler = (nummer: number): AufstellungSpieler => ({
  id: `p${String(nummer)}`,
  name: { record: `Spieler ${String(nummer)}` },
  short: { record: `S. ${String(nummer)}` },
  nummer,
});

beforeEach(() => {
  state.sent = [];
  // A rail's width, where a spot's list opens as a pop-over: jsdom has none of the observers the phone's sheet uses.
  vi.spyOn(window, "matchMedia").mockImplementation((media) => Object.assign(new EventTarget(), { media, matches: true }) as MediaQueryList);
  // jsdom lays nothing out, so „Nicht aufgestellt“'s row measures nothing.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = () => undefined;
      unobserve = () => undefined;
      disconnect = () => undefined;
    },
  );
});

function renderEditor() {
  renderUnderNext(
    <TeamAufstellung
      team={TEAM}
      rules={{}}
      title={{ record: "Ahorn vs. Eiche" }}
      lead={COPY.shared.spieltag(2)}
      aufstellung={{
        id: SPIEL,
        version: 3,
        formation: "4-4-2",
        spieler: [
          { spieler_id: "p1", starts: true, slot: 0 },
          { spieler_id: "p2", starts: true, slot: 1 },
          { spieler_id: "p3", starts: false, slot: null },
          // A pupil erased after the match was played, who started.
          { spieler_id: null, starts: true, slot: 2 },
        ],
        last: null,
      }}
      spieler={[spieler(1), spieler(2), spieler(3), spieler(4)]}
      words={AUFSTELLUNG_WORDS}
    />,
    AT_ADDRESS,
  );
}

const bar = () => screen.getByRole("region", { name: COPY.shared.verb.save });

/** Puts the pupil on the bench on the defence's first free spot. */
async function benchToPitch() {
  const defence = within(screen.getByRole("group", { name: "Abwehr" }));
  await userEvent.click(defence.getAllByRole("button", { name: AUFSTELLUNG_WORDS.lineUp })[0] as HTMLElement);
  await userEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /Spieler 3/ }));
}

describe("the line-up's editor at the team's address", () => {
  // The harm: a bar counting the named pupils, or the stored starters rather than the spots, so a team reads eleven
  // starting where ten stand; or leaving out the start of an entry naming nobody, which the write counts.
  it("counts the starters the spots and the entries naming nobody hold on its bar, beside the pupils moved", async () => {
    renderEditor();
    const line = () => bar().querySelector("p")?.textContent;
    expect(line()).toBe(COPY.aufstellung.startelfCount(3, 11));

    await benchToPitch();
    expect(line()).toBe(lineOf([COPY.aufstellung.startelfCount(4, 11), COPY.template.changesPending(1)]));
  });

  // The harm: a save sent for another club or match, which a person holding seats on two clubs could write unawares.
  it("saves for the club and the match the page was read for, on the version it read", async () => {
    renderEditor();
    await benchToPitch();
    await userEvent.click(within(bar()).getByRole("button", { name: COPY.shared.verb.save }));

    await waitFor(() => expect(state.sent).toHaveLength(1));
    expect(state.sent[0]).toStrictEqual({
      team_id: TEAM,
      id: SPIEL,
      version: 3,
      changes: { startelf: ["p1", "p2", "", "p3", "", "", "", "", "", "", ""], bank: [] },
    });
  });
});
