import { beforeEach, describe, expect, it } from "vitest";

import { COPY } from "@/core/copy/shared";
import { refusal, serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";

import type { FLAufstellungResponse, FLAufstellungSpieler } from "@/core/generated/client/types";

const TEAM = "6890a1b2c3d4e5f607250011";
const SPIEL = "6890a1b2c3d4e5f607250021";
const [ONE, TWO, THREE] = ["6890a1b2c3d4e5f607250031", "6890a1b2c3d4e5f607250032", "6890a1b2c3d4e5f607250033"] as const;

const spieler = (spieler_id: string, nummer: string): FLAufstellungSpieler => ({
  spieler_id,
  first_name: "Lea",
  last_name: "Bauer",
  nummer,
  position: null,
  rolle: null,
  is_nachnominiert: false,
});

const STORED: FLAufstellungResponse = {
  spiel: {
    spiel_id: SPIEL,
    saison_id: "2027",
    date: "2026-11-14",
    time: "16:00:00",
    team1: null,
    team2: null,
    saison_phase: "gruppenphase",
    spieltag_position: 2,
    count_spieltage_in_phase: 5,
    for_third_place: false,
    sonderereignis: null,
  },
  team_id: TEAM,
  kader: [spieler(THREE, "3"), spieler(ONE, "10"), spieler(TWO, "20")],
  named: [],
  formation: "ohne",
  spieler: [
    { spieler_id: TWO, starts: true, slot: null },
    { spieler_id: ONE, starts: false, slot: null },
  ],
  version: 3,
  marks: null,
  saison_status: "active",
  last: null,
};

/** The eleven spots as the editor sends them, each pupil on the slot given, the others free. */
const spots = (held: Record<number, string>) => Array.from({ length: 11 }, (_, slot) => held[slot] ?? "");

const refusing: { write: (() => Response) | null } = { write: null };
const reading = { stored: STORED };

beforeEach(() => {
  reading.stored = STORED;
  refusing.write = null;
});

const ENDPOINT = `/aufstellungen/spiele/${SPIEL}/teams/${TEAM}/admin`;

const backend = serveBackend(({ method, path }) => {
  if (path !== ENDPOINT) return undefined;
  if (method === "GET") return reading.stored;
  if (method !== "PUT") return undefined;
  if (refusing.write !== null) return refusing.write();
  return { version: 4 };
});
// An administrator's session, made by passkey, which the save's guard admits.
signedInRequest();

const calls = backend.sent;

const { saveAufstellung } = await import("./saveAufstellung");

describe("the league's save of a line-up", () => {
  // The write takes the line-up whole: sent for another match or club it would write that line-up, the half the editor
  // did not change left out would empty it, and a spot sent other than shown puts a pupil where the club did not, each
  // answered „Gespeichert“.
  it("writes the line-up of the match and the club it names, whole, in its formation, each starter on his spot", async () => {
    const answer = await saveAufstellung({
      team_id: TEAM,
      id: SPIEL,
      version: 3,
      changes: { formation: "4-4-2", spots: spots({ 0: ONE }), bench: [TWO] },
    });

    expect(calls.map(({ path, method, body }) => ({ endpoint: path, method, body: body ?? null }))).toStrictEqual([
      { endpoint: `/aufstellungen/spiele/${SPIEL}/teams/${TEAM}/admin`, method: "GET", body: null },
      {
        endpoint: `/aufstellungen/spiele/${SPIEL}/teams/${TEAM}/admin`,
        method: "PUT",
        // In shirt-number order, on the version the editor read.
        body: {
          formation: "4-4-2",
          spieler: [
            { spieler_id: ONE, starts: true, slot: 0 },
            { spieler_id: TWO, starts: false, slot: null },
          ],
          version: 3,
        },
      },
    ]);
    expect(answer).toStrictEqual({ ok: true, value: 4 });
  });

  // The harm: the write keeps an entry naming nobody only where it is sent, so a save leaving it out takes a played
  // match's record of a pupil who played out of it for good; and a nameless starter sent without a spot under a
  // formation, or with one under none, has the save of that played match refused.
  it("sends the stored entries naming nobody back after the pupils, a nameless starter on a spot after every named one's", async () => {
    // Stored without a formation, in shirt-number order, the nameless starter between ONE's 10 and TWO's 20: a spot by
    // that order would say whose it is.
    reading.stored = {
      ...STORED,
      spieler: [
        { spieler_id: ONE, starts: true, slot: null },
        { spieler_id: null, starts: true, slot: null },
        { spieler_id: TWO, starts: true, slot: null },
      ],
    };

    await saveAufstellung({ team_id: TEAM, id: SPIEL, version: 3, changes: { formation: "4-4-2" } });
    await saveAufstellung({ team_id: TEAM, id: SPIEL, version: 3, changes: { bench: [THREE] } });

    const [, drawn, , none] = calls;
    expect(drawn?.body).toStrictEqual({
      formation: "4-4-2",
      spieler: [
        { spieler_id: ONE, starts: true, slot: 0 },
        { spieler_id: TWO, starts: true, slot: 1 },
        { spieler_id: null, starts: true, slot: 2 },
      ],
      version: 3,
    });
    expect(none?.body).toStrictEqual({
      formation: "ohne",
      spieler: [
        { spieler_id: THREE, starts: false, slot: null },
        { spieler_id: ONE, starts: true, slot: null },
        { spieler_id: TWO, starts: true, slot: null },
        { spieler_id: null, starts: true, slot: null },
      ],
      version: 3,
    });
  });

  // The harm: the write names a refused pupil by the entry's index in the order it was sent, which the editor never
  // showed, so read by the editor's own order the mark lands on another pupil's mark.
  it("marks a pupil the write refuses on that pupil's own mark", async () => {
    // Sent in shirt-number order as THREE, ONE, TWO: the write refuses the first entry, THREE, newly named.
    refusing.write = () =>
      refusal("spieler_not_in_kader", {
        fields: [{ kind: "spieler_not_in_kader", path: ["spieler", 0, "spieler_id"], ctx: {}, in: "body" }],
      });
    const answer = await saveAufstellung({ team_id: TEAM, id: SPIEL, version: 3, changes: { bench: [ONE, THREE].sort() } });

    expect(answer).toStrictEqual({
      ok: false,
      errorCode: "spieler_not_in_kader",
      fieldErrors: { [`changes.spieler.${THREE}`]: COPY.kader.deregistered },
      kinds: { [`changes.spieler.${THREE}`]: "spieler_not_in_kader" },
    });
  });

  // The harm: a bound the backend moves, said on the screen as the figure it was when the catalogue was typed.
  it("says the nominees' gap by the bound the refusal carries", async () => {
    refusing.write = () =>
      refusal("aufstellung_nominee_without_shortage", {
        fields: [{ kind: "aufstellung_nominee_without_shortage", path: ["spieler"], ctx: { max: 9 }, in: "body" }],
      });
    const answer = await saveAufstellung({ team_id: TEAM, id: SPIEL, version: 3, changes: { bench: [ONE, THREE].sort() } });

    expect(answer).toStrictEqual({
      ok: false,
      errorCode: "aufstellung_nominee_without_shortage",
      reason: "Nachnominierte füllen nur die Lücke bis 9.",
    });
  });
});
