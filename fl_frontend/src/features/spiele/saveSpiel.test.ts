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
  spielort: {
    spielort_id: "64b000000000000000000005",
    name: "Sportpark Nord",
    maps_query: "Sportpark Nord, Frankfurt",
    note: null,
    mietpreis: 60,
  },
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
  elfmeterschiessen: { team1: 4, team2: 3 },
  sonderereignis: null,
  version: 3,
} satisfies FLPatchSpielDataPayload;

/** The write's answer where it moved no other fixture: the fixture's version after the save. */
const NOTHING_MOVED: FLPatchSpielDataResponse = {
  advanced_to: [],
  released_sides: [],
  spieltag_ends: null,
  version: 4,
};

/** The fixture the save reads before its write, every payload it writes, and what the write answers. */
const state = {
  read: null as unknown,
  elfmeterschiessenInGruppenphase: false,
  sent: [] as unknown[],
  answer: null as unknown,
};

/** Every request the save made of the write's endpoint, with its query. */
const calls: { endpoint: string; method: string }[] = [];

/** Every write sent to the Spielbestätigungen, the pass over them among them. */
const confirmations: string[] = [];

serveBackend(({ method, path, search, body }) => {
  if (method === "GET" && path === `/spiele/${SPIEL_ID}`)
    return { spiel: state.read, elfmeterschiessen_in_gruppenphase: state.elfmeterschiessenInGruppenphase };
  if (method === "POST" && path === "/outbox/handout") return { lease: null, mails: [], abandoned: 0 };
  if (method === "POST" && path.startsWith("/spielbestaetigungen/")) {
    confirmations.push(path);
    return path.endsWith("/adopt") ? ({ ...NOTHING_MOVED, spieltag_ends: "2027-03-21" } satisfies FLPatchSpielDataResponse) : {};
  }
  if (method !== "PATCH" || path !== `/spiele/${SPIEL_ID}`) return undefined;

  const endpoint = search.size > 0 ? `${path}?${search.toString()}` : path;
  calls.push({ endpoint, method });
  // A refusal the case answers with wrote nothing.
  if (!(state.answer instanceof Response)) state.sent.push(body);
  return state.answer;
});
// An administrator's session, made by passkey, which the save's guard admits.
signedInRequest();

const { saveSpiel, setAppointment } = await import("./saveSpiel");
const { adoptVorschlag } = await import("@/features/spielbestaetigungen/adoptVorschlag");
const settings = (await import("@/core/config")).frontend_config as { RESTORE_HOLD?: string };

beforeEach(() => {
  calls.length = 0;
  confirmations.length = 0;
  settings.RESTORE_HOLD = "off";
  state.read = STORED;
  state.elfmeterschiessenInGruppenphase = false;
  state.sent = [];
  state.answer = NOTHING_MOVED;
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
    // No report stamped.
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

  // The note is the one place the person learns the write moved more than their match.
  it("names each other fixture once, a released side's among them, in its number's order, and the matchday's new end", async () => {
    // One fixture both moved and released a side, and one only released it.
    state.answer = {
      ...NOTHING_MOVED,
      advanced_to: [31, 12],
      released_sides: [12, 7],
      spieltag_ends: "2027-03-21",
    } satisfies FLPatchSpielDataResponse;

    const answer = await saveSpiel(saving({ time: "18:00:00" }));

    expect(answer).toEqual({ ok: true, value: 4, note: ADMIN_COPY.spiel.alsoMoved([7, 12, 31], "2027-03-21") });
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

// The harm: a day the kept venue is taken on refused with the pointer to boxes the window does not show.
it("says a double booking of the venue on the status line of the window setting the day alone", async () => {
  state.answer = refusal("spiel_double_booked", {
    status: 409,
    fields: [{ in: "body", kind: "spiel_double_booked", ctx: { hours: 3, time: "14:00:00" }, path: ["spielort", "spielort_id"] }],
  });

  expect(await setAppointment({ id: SPIEL_ID, version: String(STORED.version), date: TODAY, time: "15:30:00" })).toStrictEqual({
    ok: false,
    errorCode: "spiel_double_booked",
    reason: "Der Spielort ist um 14:00 belegt, nötig sind 3\u00A0Stunden Abstand.",
  });
});

// The harm: a correction refused without a word on which match stands in its way, which no page beside it says.
describe("a save changing who plays a match played already", () => {
  it.each([
    [[33], "Lösch erst das Ergebnis von Spiel 33."],
    [[33, 34], "Lösch erst die Ergebnisse von Spiel 33 und 34."],
  ])("names %j to clear first", async (spiel_nrs, reason) => {
    state.answer = refusal("later_result_stands", {
      fields: [{ path: ["spiel_id"], in: "path", kind: "later_result_stands", ctx: { spiel_nrs } }],
    });

    expect(await saveSpiel(saving({ tore1: "3", tore2: "1" }))).toMatchObject({ ok: false, reason });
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

  it("runs behind an adopted Vorschlag whatever the day, whose answer names the matchday's new end", async () => {
    expect(await adoptVorschlag({ id: PICKED })).toMatchObject({ ok: true, note: ADMIN_COPY.spiel.alsoMoved([], "2027-03-21") });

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
