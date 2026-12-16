// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { AUFSTELLUNG_WORDS } from "@/features/aufstellungen/spieler";
import { serveBackend } from "@/test-support/backend";
import { renderUnderNext } from "@/test-support/nextContexts";
import { signedInRequest } from "@/test-support/session";

import type { FLAufstellungPhase, FLAufstellungResponse } from "@/core/generated/client/types";
import type { NextContexts } from "@/test-support/nextContexts";

const TEAM = "6890a1b2c3d4e5f607250012";
const OTHER_TEAM = "6890a1b2c3d4e5f607250011";
const SPIEL = "6890a1b2c3d4e5f607250021";
const PUPIL = "6890a1b2c3d4e5f607250031";
const OTHER_PUPIL = "6890a1b2c3d4e5f607250032";

const AT_ADDRESS: NextContexts = { pathname: "/admin/saisons/2027/spiele/spiel/aufstellung/team", params: {} };

// The second side's line-up, so a page taking the first side's club for the one it read is seen.
const AUFSTELLUNG: FLAufstellungResponse = {
  spiel: {
    spiel_id: SPIEL,
    saison_id: "2027",
    date: "2026-11-14",
    time: "16:00:00",
    spielort: null,
    team1: { team_id: OTHER_TEAM, name: "Ahorn", shorthand: "AHO" },
    team2: { team_id: TEAM, name: "Eiche", shorthand: "EIC" },
    saison_phase: "gruppenphase",
    spieltag_position: 2,
    count_spieltage_in_phase: 5,
    for_third_place: false,
    sonderereignis: null,
  },
  team_id: TEAM,
  kader: [{ spieler_id: PUPIL, first_name: "Lea", last_name: "Bauer", nummer: "7", position: null, rolle: null, is_nachnominiert: false }],
  named: [],
  formation: null,
  spieler: [],
  version: null,
  marks: { stored: false, phase: "locked", due_at: "2026-11-13T15:00:00Z", locks_at: "2026-11-14T14:00:00Z" },
  saison_status: "active",
  last: null,
};
let answered = AUFSTELLUNG;
const ENDPOINT = `/aufstellungen/spiele/${SPIEL}/teams/${TEAM}/admin`;
const backend = serveBackend(({ method, path }) => {
  if (path !== ENDPOINT) return undefined;
  if (method === "GET") return answered;
  return method === "PUT" ? { version: 4 } : undefined;
});
// An administrator's session, made by passkey, which the read's guard admits.
signedInRequest();

beforeEach(() => {
  // A rail's width, where a spot's list opens as a pop-over: jsdom has none of the observers the phone's sheet uses.
  vi.spyOn(window, "matchMedia").mockImplementation((media) => Object.assign(new EventTarget(), { media, matches: true }) as MediaQueryList);
});

const { default: AdminAufstellungPage } = await import("./page");

describe("a club's line-up at the league's address", () => {
  // The harm: a save sent for the other club of the match, or another match, which writes that line-up unseen and
  // answers „Gespeichert“; past the team's lock, too, the league's editor stands open.
  it("saves for the match and the club the page read, on the version it read, the team's lock past", async () => {
    renderUnderNext(
      await AdminAufstellungPage({
        params: Promise.resolve({ saison: "2027", spiel: SPIEL, team: TEAM }),
        searchParams: Promise.resolve({}),
      }),
      AT_ADDRESS,
    );

    // The squad's one pupil, on the keeper's spot of the formation a new line-up opens on.
    const keeper = within(screen.getByRole("group", { name: "Tor" }));
    await userEvent.click(keeper.getByRole("button", { name: COPY.shared.verb.lineUp }));
    await userEvent.click(screen.getByRole("option", { name: /Lea Bauer/ }));
    const bar = screen.getByRole("region", { name: COPY.shared.verb.save });
    await userEvent.click(within(bar).getByRole("button", { name: COPY.shared.verb.save }));

    await waitFor(() => expect(backend.sent.filter(({ method }) => method === "PUT")).toHaveLength(1));
    const write = backend.sent.find(({ method }) => method === "PUT");
    expect(write?.body).toStrictEqual({ formation: "4-4-2", spieler: [{ spieler_id: PUPIL, starts: true, slot: 0 }], version: null });
  });

  // The harm: a pupil who played and left the club since drops out of the match's public record, by a warning that has an
  // administrator remove him or a choice for his spot that leaves him in no list, and no save can put him back.
  it("warns of a pupil who left the squad before the team's lock, and past it draws him plain and keeps him in reach", async () => {
    onTestFinished(() => {
      answered = AUFSTELLUNG;
    });
    const markIn = async (phase: FLAufstellungPhase) => {
      answered = {
        ...AUFSTELLUNG,
        kader: AUFSTELLUNG.kader.map((row) => ({ ...row, spieler_id: OTHER_PUPIL, first_name: "Max", last_name: "Roth", nummer: "8" })),
        named: AUFSTELLUNG.kader,
        formation: "4-4-2",
        spieler: [{ spieler_id: PUPIL, starts: true, slot: 0 }],
        version: 3,
        marks: { stored: true, phase, due_at: "2026-11-13T15:00:00Z", locks_at: "2026-11-14T14:00:00Z" },
      };
      const { unmount } = renderUnderNext(
        await AdminAufstellungPage({
          params: Promise.resolve({ saison: "2027", spiel: SPIEL, team: TEAM }),
          searchParams: Promise.resolve({}),
        }),
        AT_ADDRESS,
      );
      const mark = screen.getByRole("button", { name: /Lea Bauer/ });
      const shown = {
        reason: document.getElementById(mark.getAttribute("aria-describedby") ?? "")?.textContent,
        warns: mark.querySelector(".lucide-triangle-alert") !== null,
      };
      return { shown, unmount };
    };

    const ahead = await markIn("overdue");
    expect(ahead.shown).toStrictEqual({ reason: COPY.kader.deregistered, warns: true });
    ahead.unmount();

    expect((await markIn("locked")).shown).toStrictEqual({ reason: undefined, warns: false });
    await userEvent.click(screen.getByRole("button", { name: /Lea Bauer/ }));
    await userEvent.click(screen.getByRole("option", { name: /Max Roth/ }));
    await userEvent.click(screen.getByRole("button", { name: /Max Roth/ }));
    expect(screen.getByRole("option", { name: /Lea Bauer/ })).toBeTruthy();
  });

  // The harm: a match owing no line-up, such as one against a club that has left, is served no marks before the lock, and
  // read as one without an hour it would shut the league out of a line-up it may still correct.
  it("shows and saves the stored line-up of a match owing none", async () => {
    answered = {
      ...AUFSTELLUNG,
      kader: [
        ...AUFSTELLUNG.kader,
        ...AUFSTELLUNG.kader.map((row) => ({ ...row, spieler_id: OTHER_PUPIL, first_name: "Max", last_name: "Roth", nummer: "8" })),
      ],
      formation: "4-4-2",
      spieler: [{ spieler_id: PUPIL, starts: true, slot: 0 }],
      version: 3,
      marks: null,
    };
    onTestFinished(() => {
      answered = AUFSTELLUNG;
    });
    renderUnderNext(
      await AdminAufstellungPage({
        params: Promise.resolve({ saison: "2027", spiel: SPIEL, team: TEAM }),
        searchParams: Promise.resolve({}),
      }),
      AT_ADDRESS,
    );

    await userEvent.click(screen.getByRole("button", { name: /Lea Bauer/ }));
    await userEvent.click(screen.getByRole("option", { name: /Max Roth/ }));
    const bar = screen.getByRole("region", { name: COPY.shared.verb.save });
    await userEvent.click(within(bar).getByRole("button", { name: COPY.shared.verb.save }));

    await waitFor(() =>
      expect(backend.sent.filter(({ method }) => method === "PUT").map(({ body }) => body)).toStrictEqual([
        { formation: "4-4-2", spieler: [{ spieler_id: OTHER_PUPIL, starts: true, slot: 0 }], version: 3 },
      ]),
    );
  });

  // The harm: „Noch kein Kader.“ on a finished season promises a squad that cannot come, and so rare a state never
  // meets a look at the page.
  it("says no squad and no line-up were recorded in a finished season, where none can come", async () => {
    answered = { ...AUFSTELLUNG, kader: [], saison_status: "past" };
    onTestFinished(() => {
      answered = AUFSTELLUNG;
    });
    renderUnderNext(
      await AdminAufstellungPage({
        params: Promise.resolve({ saison: "2027", spiel: SPIEL, team: TEAM }),
        searchParams: Promise.resolve({}),
      }),
      AT_ADDRESS,
    );

    expect(screen.getByText(COPY.shared.empty.unrecordedOne(COPY.shared.kader))).toBeTruthy();
    expect(screen.getByText(COPY.shared.empty.unrecorded(AUFSTELLUNG_WORDS.title))).toBeTruthy();
  });
});
