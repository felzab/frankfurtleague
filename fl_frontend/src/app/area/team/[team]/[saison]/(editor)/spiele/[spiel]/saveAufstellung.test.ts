import { describe, expect, it } from "vitest";

import { SERVER_COPY } from "@/core/serverCopy";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";
import { seat } from "@/test-support/subjectFixtures";

import type { FLAufstellungResponse } from "@/core/generated/client/types";

const TEAM = "6890a1b2c3d4e5f607250011";
const OTHER_TEAM = "6890a1b2c3d4e5f607250012";
const SPIEL = "6890a1b2c3d4e5f607250021";
const PUPILS = Array.from({ length: 11 }, (_, index) => `6890a1b2c3d4e5f6072501${String(index).padStart(2, "0")}`);

const STORED: FLAufstellungResponse = {
  spiel: {
    spiel_id: SPIEL,
    saison_id: "2027",
    date: "2026-11-14",
    time: "16:00:00",
    spielort: null,
    team1: null,
    team2: null,
    saison_phase: "gruppenphase",
    spieltag_position: 2,
    count_spieltage_in_phase: 5,
    for_third_place: false,
    sonderereignis: null,
  },
  saison_status: "active",
  team_id: TEAM,
  kader: [],
  named: [],
  formation: "ohne",
  spieler: PUPILS.map((spieler_id) => ({ spieler_id, starts: true, slot: null })),
  version: 3,
  marks: null,
  last: null,
};

// The administration's address of the line-up ends in `/admin`, which this backend leaves unanswered.
const AUFSTELLUNG = `/aufstellungen/spiele/${SPIEL}/teams/${TEAM}`;

const backend = serveBackend(({ method, path }) => {
  if (path !== AUFSTELLUNG) return undefined;
  if (method === "GET") return STORED;
  return method === "PUT" ? { version: 4 } : undefined;
});
// A person holding seats on two clubs of the season, either of which the backend admits, so only the club the save
// names keeps it to the line-up it was pressed for.
signedInRequest({
  email: "pia@example.org",
  records: { seats: [seat({ team_id: TEAM, saison_id: "2027" }), seat({ team_id: OTHER_TEAM, saison_id: "2027" })] },
});

const { saveAufstellung } = await import("./saveAufstellung");

describe("a line-up's save", () => {
  // Sent for another club the person holds a seat on, the write would change a line-up they were not editing, and sent
  // at the administration's address it would be refused to a seat holder: either way the editor's save goes astray.
  it("reads and writes the line-up of the match and the club it names, as a seat of that club", async () => {
    const answer = await saveAufstellung({ team_id: TEAM, id: SPIEL, version: 3, changes: {} });

    expect(backend.sent.map(({ path, method }) => ({ path, method }))).toStrictEqual([
      { path: AUFSTELLUNG, method: "GET" },
      { path: AUFSTELLUNG, method: "PUT" },
    ]);
    expect(answer).toStrictEqual({ ok: true, value: 4 });
  });

  // The harm: a formation chosen but not sent, or a starter sent on another spot than the pitch showed him on, which the
  // public pitch then draws where the club did not put him.
  it("sends the formation chosen and each starter on the spot the editor held for him", async () => {
    await saveAufstellung({ team_id: TEAM, id: SPIEL, version: 3, changes: { formation: "4-3-3" } });

    const write = backend.sent.find(({ method }) => method === "PUT");
    expect(write?.body).toStrictEqual({
      formation: "4-3-3",
      spieler: PUPILS.map((spieler_id, slot) => ({ spieler_id, starts: true, slot })),
      version: 3,
    });
  });

  // A short line-up is saved, never refused, so a plain „Gespeichert“ would leave the club unaware before the match day.
  it("names what a short line-up lacks in its note", async () => {
    const answer = await saveAufstellung({
      team_id: TEAM,
      id: SPIEL,
      version: 3,
      changes: { spots: Array.from({ length: 11 }, () => ""), bench: PUPILS.slice(0, 9) },
    });

    expect(answer).toStrictEqual({
      ok: true,
      value: 4,
      note: SERVER_COPY.aufstellung.savedShort([SERVER_COPY.aufstellung.shortfall.picked(9), SERVER_COPY.aufstellung.shortfall.startelf]),
    });
  });
});
