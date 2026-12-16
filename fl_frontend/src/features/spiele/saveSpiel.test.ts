import { isDeepStrictEqual } from "node:util";

import { beforeEach, describe, expect, it, vi } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { refusal, serveBackend } from "@/test-support/backend";
import { afterTasks } from "@/test-support/nextRequest";
import { signedInRequest } from "@/test-support/session";

import type { FLPatchSpielDataPayload, FLPatchSpielDataResponse, FLSpielJoinedAdmin } from "@/core/generated/client/types";

const SPIEL_ID = "64b000000000000000000001";
const PICKED = "64b00000000000000000000a";

/** The league's calendar day as every case runs, set before the session is made so its stamps share the clock. */
const TODAY = "2027-03-10";
vi.setSystemTime(new Date(`${TODAY}T12:00:00+01:00`));

/** A knockout fixture with every field set, so a save dropping one it does not change is seen. */
const STORED: FLSpielJoinedAdmin = {
  id: SPIEL_ID,
  spieltag_id: "64b000000000000000000002",
  team1: { team_id: "64b000000000000000000003", name: "Woehlerschule", shorthand: "WO", gruppe: "A", logo_id: null, exited: null, tore: 2 },
  team2: {
    team_id: "64b000000000000000000004",
    name: "Ernst-Reuter-Schule",
    shorthand: "ER",
    gruppe: "A",
    logo_id: null,
    exited: null,
    tore: 2,
  },
  team1_quelle: { type: "spiel", spiel_nr: 25, ausgang: "sieger" },
  team2_quelle: { type: "spiel", spiel_nr: 26, ausgang: "sieger" },
  date: "2027-03-14",
  time: "15:30:00",
  spielort: { spielort_id: "64b000000000000000000005", name: "Sportpark Nord", maps_query: "Sportpark Nord, Frankfurt", mietpreis: 60 },
  schiedsrichter: { schiedsrichter_id: "64b000000000000000000006", name: "Lena Brandt", payment: 25 },
  ergebnis: "2:2",
  elfmeterschiessen: { team1: 4, team2: 3 },
  spiel_nr: 29,
  sonderereignis: null,
  saison_phase: "halbfinale",
  saison_id: "2027",
  ansetzung_confirmed: null,
  for_third_place: false,
  version: 3,
};

/** The fixture as the write is sent it where the editor changed nothing it shows. */
const SENT_AS_STORED = {
  date: "2027-03-14",
  time: "15:30:00",
  spielort: { spielort_id: "64b000000000000000000005", mietpreis: 60 },
  schiedsrichter: { schiedsrichter_id: "64b000000000000000000006", payment: 25 },
  team1: { team_id: "64b000000000000000000003", tore: 2 },
  team2: { team_id: "64b000000000000000000004", tore: 2 },
  team1_quelle: { type: "spiel", spiel_nr: 25, ausgang: "sieger" },
  team2_quelle: { type: "spiel", spiel_nr: 26, ausgang: "sieger" },
  elfmeterschiessen: { team1: 4, team2: 3 },
  sonderereignis: null,
  version: 3,
  // The later results the save deletes: none here.
  voided_ergebnisse: [],
} satisfies FLPatchSpielDataPayload;

/** The write's answer where it moved no other fixture: the fixture's version after the save. */
const NOTHING_MOVED: FLPatchSpielDataResponse = {
  advanced_to: [],
  released_sides: [],
  version: 4,
  voided_ergebnisse: [],
};

const VOIDED_NONE = { voided_ergebnis: null, voided_elfmeterschiessen: null, voided_sonderereignis: null };

/**
 * The fixture the save reads before its write, every payload it writes, what the write answers, and what the write's
 * dry run reports, which names the results the write would delete.
 */
const state = {
  read: null as unknown,
  elfmeterschiessenInGruppenphase: false,
  // The later fixtures the dry run names, by id, which the question's rows read.
  later: {} as Record<string, FLSpielJoinedAdmin>,
  sent: [] as unknown[],
  answer: null as unknown,
  dryRun: null as unknown,
  // What the backend comes to hold once it has answered a request, a later result entered or removed between two
  // requests of one press: called with the request's endpoint after its answer is composed.
  answered: null as ((endpoint: string) => void) | null,
};

/** Every request the save made of the write's endpoint, its dry run's among them, with its query. */
const calls: { endpoint: string; method: string }[] = [];

/** Every write sent to the Spielbestätigungen, the pass over them among them. */
const confirmations: string[] = [];

/** The dry run's report, or the write's answer: a refusal where it names other results to delete than the report. */
function patched(dryRun: boolean, body: FLPatchSpielDataPayload) {
  const report = state.dryRun as FLPatchSpielDataResponse;
  if (dryRun) return report;
  if (!isDeepStrictEqual(body.voided_ergebnisse ?? [], report.voided_ergebnisse)) return refusal("voided_results_stale");
  state.sent.push(body);
  return state.answer;
}

// The backend answers the reads, the dry run and the write, refusing a write that names other results to delete than its
// dry run reports, as the backend does.
serveBackend(({ method, path, search, body }) => {
  if (method === "GET" && path === `/spiele/${SPIEL_ID}`)
    return { spiel: state.read, elfmeterschiessen_in_gruppenphase: state.elfmeterschiessenInGruppenphase };
  if (method === "GET" && path.startsWith("/spiele/")) {
    const later = state.later[path.slice("/spiele/".length)];
    return later === undefined ? refusal("document_not_found") : { spiel: later };
  }
  if (method === "POST" && path === "/outbox/handout") return { lease: null, mails: [], abandoned: 0 };
  if (method === "POST" && path.startsWith("/spielbestaetigungen/")) {
    confirmations.push(path);
    return path.endsWith("/sweep") ? {} : new Response(null, { status: 204 });
  }
  if (method !== "PATCH" || path !== `/spiele/${SPIEL_ID}`) return undefined;

  const endpoint = search.size > 0 ? `${path}?${search.toString()}` : path;
  calls.push({ endpoint, method });
  const answer = patched(search.get("dry_run") === "true", body as FLPatchSpielDataPayload);
  state.answered?.(endpoint);
  return answer;
});
// An administrator's session, made by passkey, which the save's guard admits.
signedInRequest();

const { saveSpiel } = await import("./saveSpiel");
const { adoptVorschlag } = await import("@/features/spielbestaetigungen/adoptVorschlag");
const settings = (await import("@/core/config")).frontend_config as { RESTORE_HOLD?: string };

const DRY_RUN = `/spiele/${SPIEL_ID}?dry_run=true`;

beforeEach(() => {
  calls.length = 0;
  confirmations.length = 0;
  settings.RESTORE_HOLD = "off";
  state.read = STORED;
  state.elfmeterschiessenInGruppenphase = false;
  state.later = {};
  state.sent = [];
  state.answer = NOTHING_MOVED;
  state.dryRun = NOTHING_MOVED;
  state.answered = null;
});

/** A save of these changes on the version the editor was read at, carrying over no report. */
const saving = (changes: Parameters<typeof saveSpiel>[0] extends infer Sent ? (Sent extends { changes: infer C } ? C : never) : never) => ({
  id: SPIEL_ID,
  version: STORED.version,
  adoptsBericht: null,
  showsBericht: null,
  changes,
});

describe("the match editor's save", () => {
  it("sends the changes over every field the editor leaves, as stored, on the version it read, answering the new one", async () => {
    const answer = await saveSpiel(saving({ time: "18:00:00" }));

    expect(answer).toEqual({ ok: true, value: 4 });
    // The write alone, deleting nothing here, so no dry run is asked, and no report stamped.
    expect(calls.map(({ endpoint, method }) => ({ endpoint, method }))).toStrictEqual([{ endpoint: `/spiele/${SPIEL_ID}`, method: "PATCH" }]);
    expect(state.sent).toEqual([{ ...SENT_AS_STORED, time: "18:00:00" }]);
  });

  // The harm: a report agreeing with a result typed in by hand, never adopted, so its cards never reach the public page.
  it("sends a save changing no field that adopts the report to the write, stamping that report's version", async () => {
    // A report a referee entered fresh stands at version 0.
    const answer = await saveSpiel({ ...saving({}), adoptsBericht: 0 });

    expect(answer).toEqual({ ok: true, value: 4 });
    expect(calls.map(({ endpoint }) => endpoint)).toStrictEqual([`/spiele/${SPIEL_ID}?adopts_bericht=0`]);
    expect(state.sent).toEqual([SENT_AS_STORED]);
  });

  // The harm: a result saved unlike the report the editor showed leaves the report's task open on the Übersicht for good.
  it("sends the version of the report the editor showed beside an adoption, so the write can set that report aside", async () => {
    await saveSpiel({ ...saving({ time: "18:00:00" }), showsBericht: 3 });
    await saveSpiel({ ...saving({}), adoptsBericht: 0, showsBericht: 0 });

    expect(calls.map(({ endpoint }) => endpoint)).toStrictEqual([
      `/spiele/${SPIEL_ID}?shows_bericht=3`,
      `/spiele/${SPIEL_ID}?adopts_bericht=0&shows_bericht=0`,
    ]);
  });

  // The harm: a played match whose referee was erased loses its booking and the fee it recorded on any save of it.
  it("sends a booking naming nobody back as one, with its fee", async () => {
    state.read = { ...STORED, schiedsrichter: { schiedsrichter_id: null, name: null, payment: 25 } };

    await saveSpiel(saving({ time: "18:00:00" }));

    expect(state.sent).toEqual([{ ...SENT_AS_STORED, time: "18:00:00", schiedsrichter: { schiedsrichter_id: null, payment: 25 } }]);
  });

  it("stands a hand-picked club on its side without the side's source, which the bracket would otherwise put back", async () => {
    await saveSpiel(saving({ team2: PICKED }));

    expect(state.sent).toMatchObject([
      { team1: SENT_AS_STORED.team1, team1_quelle: SENT_AS_STORED.team1_quelle, team2: { team_id: PICKED, tore: 2 }, team2_quelle: null },
    ]);
  });

  // The note is the one place the person learns the write moved other fixtures.
  it("names each other fixture once, a released side's among them, in its number's order", async () => {
    // One fixture both moved and released a side, and one only released it.
    state.answer = { ...NOTHING_MOVED, advanced_to: [31, 12], released_sides: [12, 7] } satisfies FLPatchSpielDataResponse;

    const answer = await saveSpiel(saving({ time: "18:00:00" }));

    expect(answer).toEqual({ ok: true, value: 4, note: ADMIN_COPY.spiel.alsoChanged([7, 12, 31]) });
  });

  it("sends no goals and no shoot-out with an event that leaves the match without a typed result", async () => {
    for (const sonderereignis of ["nichtantreten_team2", "spielverlust_team1", "ausgefallen"]) {
      await saveSpiel(saving({ sonderereignis }));
    }

    expect(state.sent).toMatchObject([
      // A forfeit's goals are the award the write composes.
      { sonderereignis: "nichtantreten_team2", team1: { tore: null }, team2: { tore: null }, elfmeterschiessen: null },
      { sonderereignis: "spielverlust_team1", team1: { tore: null }, team2: { tore: null }, elfmeterschiessen: null },
      { sonderereignis: "ausgefallen", team1: { tore: null }, team2: { tore: null }, elfmeterschiessen: null },
    ]);
  });

  it("never turns a no-show's awarded goals into a played result once the no-show is taken back", async () => {
    state.read = {
      ...STORED,
      team1: { team_id: "64b000000000000000000003", name: "Woehlerschule", shorthand: "WO", gruppe: "A", logo_id: null, exited: null, tore: 3 },
      team2: {
        team_id: "64b000000000000000000004",
        name: "Ernst-Reuter-Schule",
        shorthand: "ER",
        gruppe: "A",
        logo_id: null,
        exited: null,
        tore: 0,
      },
      ergebnis: "3:0",
      elfmeterschiessen: null,
      sonderereignis: "nichtantreten_team2",
    } satisfies FLSpielJoinedAdmin;

    // „Keines“, the select's empty entry, which the save reads as no event.
    await saveSpiel(saving({ sonderereignis: "" }));

    expect(state.sent).toMatchObject([{ sonderereignis: null, team1: { tore: null }, team2: { tore: null } }]);
  });

  it("asks for each booking's money and each side's goals the save needs, writing nothing", async () => {
    const answer = await saveSpiel(saving({ mietpreis: "", payment: "", tore1: "", tore2: "" }));

    const required = COPY.shared.field.required;
    expect(answer).toStrictEqual({
      ok: false,
      fieldErrors: { "changes.mietpreis": required, "changes.payment": required, "changes.tore1": required, "changes.tore2": required },
      kinds: { "changes.mietpreis": "required", "changes.payment": "required", "changes.tore1": "required", "changes.tore2": "required" },
    });
    expect(state.sent).toEqual([]);
  });

  // The harm: a knockout's level match saved with one shoot-out figure, which the write cannot carry half of: the
  // save would send no shoot-out and drop the typed figure, leaving the match undecided with nothing said.
  it("asks for the shoot-out's other figure once one is typed, writing nothing", async () => {
    const answer = await saveSpiel(saving({ elfmeterschiessen2: "" }));

    expect(answer).toStrictEqual({
      ok: false,
      fieldErrors: { "changes.elfmeterschiessen2": COPY.shared.field.required },
      kinds: { "changes.elfmeterschiessen2": "required" },
    });
    expect(state.sent).toEqual([]);
  });

  // The harm: a level group result sent without the shoot-out its season decides it by, which the write refuses, an
  // abandoned one's included; or an abandoned match left without a result while the league decides, held back for one.
  it("asks for both figures of a level group match's shoot-out where its season plays one, an abandoned match's too", async () => {
    state.read = { ...STORED, saison_phase: "gruppenphase", elfmeterschiessen: null } satisfies FLSpielJoinedAdmin;
    state.elfmeterschiessenInGruppenphase = true;

    const required = COPY.shared.field.required;
    for (const changes of [{ time: "18:00:00" }, { sonderereignis: "abgebrochen" }] as const) {
      expect(await saveSpiel(saving(changes))).toStrictEqual({
        ok: false,
        fieldErrors: { "changes.elfmeterschiessen1": required, "changes.elfmeterschiessen2": required },
        kinds: { "changes.elfmeterschiessen1": "required", "changes.elfmeterschiessen2": "required" },
      });
    }
    expect(state.sent).toEqual([]);

    expect(await saveSpiel(saving({ sonderereignis: "abgebrochen", hasErgebnis: false }))).toEqual({ ok: true, value: 4 });
    expect(state.sent).toMatchObject([{ sonderereignis: "abgebrochen", elfmeterschiessen: null, team1: { tore: null } }]);

    await saveSpiel(saving({ elfmeterschiessen1: "4", elfmeterschiessen2: "3" }));
    expect(state.sent[1]).toMatchObject({ elfmeterschiessen: { team1: 4, team2: 3 } });
  });

  // The harm: a double booking, a retired venue, an unconfirmed referee or a departed club marks no box, its phrase
  // shown nowhere, since the write names each by the path its payload nests the resource under.
  it("stands each fault the write names on the box of the resource it nests, by the write's own paths", async () => {
    const body = { ctx: {}, in: "body" } as const;
    state.answer = refusal("spiel_double_booked", {
      status: 409,
      fields: [
        { ...body, kind: "spiel_double_booked", ctx: { hours: 4, time: "14:00:00" }, path: ["spielort", "spielort_id"] },
        { ...body, kind: "eligibility_disqualified", path: ["team1", "team_id"] },
      ],
    });

    const answer = await saveSpiel(saving({ spielort: PICKED }));

    expect(answer).toStrictEqual({
      ok: false,
      errorCode: "spiel_double_booked",
      fieldErrors: { "changes.spielort": COPY.spielplan.tooCloseTo(4, "14:00:00"), "changes.team1": ADMIN_COPY.departed },
      kinds: { "changes.spielort": "spiel_double_booked", "changes.team1": "eligibility_disqualified" },
    });
  });
});

// The harm: a save deleting later matches' stored results unasked, which only its done line names afterwards.
describe("the match editor's question before it deletes a later result", () => {
  const VOIDED_33 = {
    spiel_id: "64b000000000000000000007",
    spiel_nr: 33,
    ...VOIDED_NONE,
    voided_ergebnis: "1:1",
    voided_elfmeterschiessen: { team1: 5, team2: 4 },
  };
  const VOIDED_31 = { spiel_id: "64b000000000000000000009", spiel_nr: 31, ...VOIDED_NONE, voided_ergebnis: "2:0" };

  /** A later fixture as the admin read serves it, by its two clubs, which the „Spiele“ list names it by. */
  const laterSpiel = (id: string, spiel_nr: number, team1: string, team2: string): FLSpielJoinedAdmin => ({
    ...STORED,
    id,
    spiel_nr,
    team1: { team_id: `${id.slice(0, -1)}c`, name: team1, shorthand: "AA", gruppe: "A", logo_id: null, exited: null, tore: 1 },
    team2: { team_id: `${id.slice(0, -1)}d`, name: team2, shorthand: "BB", gruppe: "A", logo_id: null, exited: null, tore: 1 },
  });

  // Each match the save would delete a result of, by its two clubs, with that result as its row shows it.
  const ROW_31 = {
    label: COPY.page.spiel({ record: "Goethe-Gymnasium" }, { record: "Schiller-Schule" }),
    value: COPY.spielplan.score({ team1: 2, team2: 0 }, null),
  };
  const ROW_33 = {
    label: COPY.page.spiel({ record: "Carl-Schurz-Schule" }, { record: "Bettina-Schule" }),
    value: COPY.spielplan.score({ team1: 1, team2: 1 }, { team1: 5, team2: 4 }),
  };

  beforeEach(() => {
    state.later = {
      [VOIDED_31.spiel_id]: laterSpiel(VOIDED_31.spiel_id, 31, "Goethe-Gymnasium", "Schiller-Schule"),
      [VOIDED_33.spiel_id]: laterSpiel(VOIDED_33.spiel_id, 33, "Carl-Schurz-Schule", "Bettina-Schule"),
    };
    state.dryRun = {
      ...NOTHING_MOVED,
      // An occupant moved into match 32, not yet played, deletes nothing there.
      advanced_to: [33, 32],
      released_sides: [31],
      voided_ergebnisse: [VOIDED_31, VOIDED_33],
    } satisfies FLPatchSpielDataResponse;
  });

  /** The question a save of these changes answers with first, whose token a confirmation of it sends back. */
  const asked = async (changes: Parameters<typeof saving>[0]) => {
    const answer = await saveSpiel(saving(changes));
    if (answer.ok || answer.ask === undefined) throw new Error("the save asked nothing");
    return answer.ask;
  };

  // Neither the „Spiele“ list nor the match editor shows a match's number, so a question naming numbers alone names no
  // match the person can find.
  it("holds the save back with its question, a row for each match the write's own dry run would delete a result of, and writes nothing", async () => {
    const question = await asked({ tore1: "3", tore2: "1" });

    expect(question).toMatchObject({ subject: COPY.spielplan.ergebnis, consequence: ADMIN_COPY.spiel.voids(2), facts: [ROW_31, ROW_33] });
    // The write, refused for the results it would delete unasked, and then the dry run that words the question.
    expect(calls.map(({ endpoint }) => endpoint)).toStrictEqual([`/spiele/${SPIEL_ID}`, DRY_RUN]);
    expect(state.sent).toEqual([]);
  });

  it("writes once the person confirmed it, naming to the write exactly the results it was asked about", async () => {
    const { confirm } = await asked({ tore1: "3", tore2: "1" });

    const answer = await saveSpiel({ ...saving({ tore1: "3", tore2: "1" }), confirm });

    expect(answer).toMatchObject({ ok: true, value: 4 });
    expect(calls.map(({ endpoint }) => endpoint)).toStrictEqual([`/spiele/${SPIEL_ID}`, DRY_RUN, `/spiele/${SPIEL_ID}`]);
    // The write is the gate: it deletes these and refuses where its own transaction would delete others.
    expect(state.sent).toMatchObject([{ voided_ergebnisse: [VOIDED_31, VOIDED_33] }]);
  });

  it("asks again, from the write's refusal, where the save would now delete other results than those confirmed, or another value of one", async () => {
    const { confirm } = await asked({ tore1: "3", tore2: "1" });
    const VOIDED_35 = { spiel_id: "64b00000000000000000000b", spiel_nr: 35, ...VOIDED_NONE, voided_ergebnis: "0:1" };
    state.later[VOIDED_35.spiel_id] = laterSpiel(VOIDED_35.spiel_id, 35, "Ziehenschule", "Liebigschule");
    const ROW_35 = {
      label: COPY.page.spiel({ record: "Ziehenschule" }, { record: "Liebigschule" }),
      value: COPY.spielplan.score({ team1: 0, team2: 1 }, null),
    };
    const since = [
      { voided: [VOIDED_33], rows: [ROW_33] },
      // Match 31's 2:0 corrected to 3:0 since the question: a confirmation given while 2:0 stood covers no other.
      {
        voided: [{ ...VOIDED_31, voided_ergebnis: "3:0" }, VOIDED_33],
        rows: [{ ...ROW_31, value: COPY.spielplan.score({ team1: 3, team2: 0 }, null) }, ROW_33],
      },
      // Match 35's result entered since the question.
      { voided: [VOIDED_31, VOIDED_33, VOIDED_35], rows: [ROW_31, ROW_33, ROW_35] },
    ];

    for (const { voided, rows } of since) {
      calls.length = 0;
      state.dryRun = { ...(state.dryRun as FLPatchSpielDataResponse), voided_ergebnisse: voided };
      const answer = await saveSpiel({ ...saving({ tore1: "3", tore2: "1" }), confirm });

      expect(answer).toMatchObject({ ok: false, ask: { consequence: ADMIN_COPY.spiel.voids(rows.length), facts: rows } });
      // The write, refused for the results the token no longer names, and the dry run that words the question again.
      expect(calls.map(({ endpoint }) => endpoint)).toStrictEqual([`/spiele/${SPIEL_ID}`, DRY_RUN]);
    }
    expect(state.sent).toEqual([]);
  });

  // The harm: a save that would now delete nothing answered „Das löscht ein späteres Ergebnis.“, untrue at that
  // moment, so the person gives up a save a second press would land.
  it("answers the stale-page line where the result the write refused to delete is gone before its dry run", async () => {
    // Matches 31's and 33's results removed once the write has refused, so its dry run finds nothing to delete.
    state.answered = (endpoint) => {
      if (endpoint === `/spiele/${SPIEL_ID}`) state.dryRun = NOTHING_MOVED;
    };

    const answer = await saveSpiel(saving({ tore1: "3", tore2: "1" }));

    expect(answer).toStrictEqual({ ok: false, reason: COPY.shared.failure.stale });
    expect(calls.map(({ endpoint }) => endpoint)).toStrictEqual([`/spiele/${SPIEL_ID}`, DRY_RUN]);
    expect(state.sent).toEqual([]);
  });
});

/* The harm: a match moved or called off on its own day, whose kick-off comes before the hourly pass, so nobody asked about
   it is told; or every other save mailing each typing slip at once. */
describe("the pass over the Spielbestätigungen behind an act", () => {
  const SWEEP = "/spielbestaetigungen/sweep";

  /** What the Spielbestätigungen were sent once the work behind the response has run. */
  const behindTheResponse = async () => {
    for (const task of afterTasks.splice(0)) await task();
    return confirmations;
  };

  it.each([
    { on: "the day it is moved off", stored: TODAY, changes: { date: "2027-03-14" }, passes: [SWEEP] },
    { on: "the day it is moved onto", stored: "2027-03-14", changes: { date: TODAY }, passes: [SWEEP] },
    { on: "any other day", stored: "2027-03-14", changes: { date: "2027-03-11" }, passes: [] },
  ])("runs once for a match saved on $on, or waits for the hour: $passes", async ({ stored, changes, passes }) => {
    state.read = { ...STORED, date: stored };

    expect(await saveSpiel(saving(changes))).toEqual({ ok: true, value: 4 });

    expect(confirmations, "the pass ran before the answer").toStrictEqual([]);
    expect(await behindTheResponse()).toStrictEqual(passes);
  });

  it("runs behind an adopted Vorschlag whatever the day", async () => {
    await adoptVorschlag({ id: PICKED });

    expect(await behindTheResponse()).toStrictEqual([`/spielbestaetigungen/${PICKED}/adopt`, SWEEP]);
  });

  // The harm: a fixture confirmed on restored data nobody has read back yet.
  it("does not run while a restore holds the background jobs", async () => {
    settings.RESTORE_HOLD = "on";
    state.read = { ...STORED, date: TODAY };

    await saveSpiel(saving({ time: "18:00:00" }));

    expect(await behindTheResponse()).toStrictEqual([]);
  });
});
