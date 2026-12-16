// @vitest-environment jsdom
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { textOf } from "@/core/copy";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { FLSonderereignis } from "@/core/generated/client/types";
import { SERVER_COPY } from "@/core/serverCopy";
import { AnswerRows } from "@/kit/AnswerRows";
import { DraftUnsaved } from "@/kit/draftUnsaved";
import { serveBackend } from "@/test-support/backend";
import { renderUnderNext } from "@/test-support/nextContexts";
import { signedInRequest } from "@/test-support/session";

import type { FLSpielbestaetigungEditorRow, FLSpieleAdminSingleResponse, FLSpielEditorBericht } from "@/core/generated/client/types";
import type { ReactElement } from "react";
import type { SpielEditor } from "./SpielEditor";

const SPIEL_ID = "64b000000000000000000001";
const TEAM1 = "64b000000000000000000003";
const TEAM2 = "64b000000000000000000004";

/** A dated group match whose first side's club has stored a line-up and whose second side's has not. */
const VIEW: FLSpieleAdminSingleResponse = {
  spiel: {
    id: SPIEL_ID,
    spieltag_id: "64b000000000000000000002",
    team1: { team_id: TEAM1, name: "Ahorn", shorthand: "AHO", gruppe: "A", logo_id: null, exited: null, tore: null },
    team2: { team_id: TEAM2, name: "Eiche", shorthand: "EIC", gruppe: "A", logo_id: null, exited: null, tore: null },
    team1_quelle: null,
    team2_quelle: null,
    date: "2026-11-14",
    time: "16:00:00",
    spielort: null,
    schiedsrichter: null,
    ergebnis: null,
    elfmeterschiessen: null,
    spiel_nr: 3,
    sonderereignis: null,
    saison_phase: "gruppenphase",
    saison_id: "2027",
    ansetzung_confirmed: null,
    for_third_place: false,
    version: 3,
  },
  aufstellungen: { team1: { count: 14, starters: 11 }, team2: null },
  aufstellung_marks: {
    team1: { stored: true, phase: "overdue", due_at: "2026-11-11T15:00:00Z", locks_at: "2026-11-14T14:00:00Z" },
    team2: { stored: false, phase: "overdue", due_at: "2026-11-11T15:00:00Z", locks_at: "2026-11-14T14:00:00Z" },
  },
  spieltag_start: "2026-11-13",
  spieltag_end: "2026-11-15",
  request_on: null,
  stand_in_enterable: false,
  saison_status: "active",
  saison_begun: true,
  elfmeterschiessen_in_gruppenphase: false,
  schiedsrichter: [],
  spielbericht: null,
  spielbestaetigungen: [],
  spielorte: [],
  teams: null,
  photo_ids: [],
  without_einwilligung: [],
};

let served = VIEW;

serveBackend(({ method, path }) => (method === "GET" && path === `/spiele/${SPIEL_ID}` ? served : undefined));
// An administrator's session, made by passkey, which the read's guard admits.
signedInRequest();

const { default: SpielEditorPage } = await import("./page");
const { enterStandInZusage } = await import("./enterStandInZusage");

async function editorOver(view: FLSpieleAdminSingleResponse) {
  served = view;
  return (await SpielEditorPage({
    params: Promise.resolve({ saison: "2027", spiel: SPIEL_ID }),
    searchParams: Promise.resolve({}),
  })) as ReactElement<Parameters<typeof SpielEditor>[0]>;
}

describe("the match editor's links to the line-ups", () => {
  // The harm: one club's line-up counted under the other's name, or a row leading to the other club's line-up, so the
  // league reads a missing line-up as entered and enters it for the wrong club.
  it("states and links each side's own club's line-up", async () => {
    const editor = await editorOver(VIEW);

    const words = COPY.aufstellung;
    expect(editor.props.aufstellungen).toStrictEqual([
      {
        id: "team1",
        href: `/admin/saisons/2027/spiele/${SPIEL_ID}/aufstellung/${TEAM1}`,
        name: words.ofTeam({ record: "Ahorn" }),
        line: words.counts(14, 11, 11),
      },
      {
        id: "team2",
        href: `/admin/saisons/2027/spiele/${SPIEL_ID}/aufstellung/${TEAM2}`,
        name: words.ofTeam({ record: "Eiche" }),
        // The chip the club's own pages draw past the due mark, on the side with none stored alone.
        chip: { tone: "danger", label: words.overdue },
        line: words.missing,
      },
    ]);
  });

  // The harm: a line-up still missing past the club's lock drawn with the club's grey „Gesperrt“, so the league reads
  // as locked to it a line-up its own page still enters.
  it("draws a line-up missing past the club's lock as overdue", async () => {
    const team2 = { stored: false, phase: "locked" as const, due_at: "2026-11-11T15:00:00Z", locks_at: "2026-11-14T14:00:00Z" };
    const editor = await editorOver({ ...VIEW, aufstellung_marks: { ...VIEW.aufstellung_marks, team2 } });

    expect(editor.props.aufstellungen.map(({ chip }) => chip)).toStrictEqual([undefined, { tone: "danger", label: COPY.aufstellung.overdue }]);
  });

  // The harm: a line-up nobody can enter any more drawn as „Fehlt“ and „Überfällig“, or the row leading to a stored one
  // lost.
  it("keeps each side's row on a finished season's match, saying only what is stored", async () => {
    const editor = await editorOver({ ...VIEW, saison_status: "past" });

    expect(editor.props.aufstellungen.map(({ chip, line }) => ({ chip, line }))).toStrictEqual([
      { chip: undefined, line: COPY.aufstellung.counts(14, 11, 11) },
      { chip: undefined, line: undefined },
    ]);
  });
});

describe("the match editor's report", () => {
  const LINA = "64b000000000000000000021";
  const MIA = "64b000000000000000000022";
  const named = [
    { spieler_id: LINA, first_name: "Lina", last_name: "Lang" },
    { spieler_id: MIA, first_name: "Mia", last_name: "Mit" },
  ];
  type Moved = FLSpielEditorBericht["sides_changed"];
  const bericht = (state: FLSpielEditorBericht["state"], moved: Moved): FLSpielEditorBericht => ({
    state,
    sides_changed: moved,
    version: 2,
    ergebnis_vorschlag: { team1_tore: 1, team2_tore: 0, elfmeterschiessen: null, sonderereignis: null },
    scorers: [{ side: "team1", spieler_id: LINA, minute: "23", eigentor: false }],
    cards: [
      { side: "team2", spieler_id: MIA, minute: "61", colour: "rot" },
      { side: "team1", spieler_id: LINA, minute: "10", colour: "gelb" },
    ],
    remarks: "Rot nach Tätlichkeit.",
    named,
  });
  const reportOver = async (state: FLSpielEditorBericht["state"], moved: Moved = state === "sides_changed" ? ["team2"] : []) =>
    (await editorOver({ ...VIEW, spielbericht: bericht(state, moved) })).props;

  // The harm: an administrator answering a school about a red card finds neither the card, nor whom it was shown to,
  // nor what the referee wrote.
  it("draws the goals and the cards by minute, each by its pupil and club, and the remarks", async () => {
    const { spielbericht } = await reportOver("proposed");

    const words = SERVER_COPY.saison.spiel;
    expect(spielbericht.rows.map(({ name, plaque, cells }) => [textOf(name), plaque, cells.event, cells.minute])).toStrictEqual([
      ["Lina Lang", { record: "AHO" }, words.card.gelb, { record: "10" }],
      ["Lina Lang", { record: "AHO" }, COPY.spielplan.goal, { record: "23" }],
      ["Mia Mit", { record: "EIC" }, words.card.rot, { record: "61" }],
    ]);
    expect(spielbericht.remarks).toStrictEqual({ record: "Rot nach Tätlichkeit." });
  });

  // The harm: a report the knockout has since put other clubs beside lists the old club's pupils under the new sides'
  // plaques, as if they had played for them.
  it("draws none of the entries of a report naming other clubs, only that it does", async () => {
    const { spielbericht, adoption } = await reportOver("sides_changed");

    expect([spielbericht.rows, spielbericht.remarks, spielbericht.sidesChanged, adoption]).toStrictEqual([
      [],
      null,
      SERVER_COPY.overview.spielbericht.sides_changed,
      null,
    ]);
  });

  // The harm: once the league declares such a match lost, or calls it off, its state names that decision, and the old
  // club's pupils come back under the new sides' plaques.
  it.each(["awarded", "cancelled"] as const)("draws none of the entries of a report naming other clubs whose state reads %s", async (state) => {
    const { spielbericht } = await reportOver(state, ["team2"]);

    expect([spielbericht.rows, spielbericht.remarks, spielbericht.sidesChanged]).toStrictEqual([
      [],
      null,
      SERVER_COPY.overview.spielbericht.sides_changed,
    ]);
  });

  // The harm: a report the administrator set aside offered for „Übernehmen“, which a colleague presses and saves, so the
  // referee's score replaces the one decided; or one differing offered no way to close it but changing the result.
  it("offers „Übernehmen“ on an open report, „Verwerfen“ on a differing one alone, and neither once set aside", async () => {
    // One read at a time: the backend's stand-in serves the view set last.
    const offered = [];
    for (const state of ["proposed", "differing", "set_aside", "adopted"] as const) {
      offered.push((await reportOver(state)).adoption?.differing ?? null);
    }

    expect(offered).toStrictEqual([false, true, null, null]);
  });

  // The harm: a report adopted with its remark unread, which may ask for a correction of the very goals adopted.
  it("says beside „Übernehmen“ that the report holds remarks, and nothing where it holds none", async () => {
    const lines = [];
    for (const remarks of ["Das 1:0 schoss Mia Mit.", null]) {
      lines.push((await editorOver({ ...VIEW, spielbericht: { ...bericht("proposed", []), remarks } })).props.adoption?.text);
    }

    const score = COPY.spielplan.score({ team1: 1, team2: 0 }, null);
    expect(lines).toStrictEqual([
      ADMIN_COPY.spiel.fromSpielbericht(COPY.shared.line([score, COPY.spielplan.remarks])),
      ADMIN_COPY.spiel.fromSpielbericht(score),
    ]);
  });

  // The harm: a result saved unlike the report stands over the report's goals as if they agreed, nothing saying the save
  // set the report aside.
  it("says what a report set aside proposed, and of no other report", async () => {
    const lines = [];
    for (const state of ["proposed", "differing", "set_aside", "adopted"] as const) {
      lines.push((await reportOver(state)).spielbericht.setAside);
    }

    const proposed = ADMIN_COPY.spiel.fromSpielbericht(
      COPY.shared.line([COPY.spielplan.score({ team1: 1, team2: 0 }, null), COPY.spielplan.remarks]),
    );
    expect(lines).toStrictEqual([null, null, COPY.shared.line([proposed, COPY.shared.toast.done.discard]), null]);
  });

  describe("proposing a level abandoned group match", () => {
    const abandoned: FLSpielEditorBericht["ergebnis_vorschlag"] = {
      team1_tore: 1,
      team2_tore: 1,
      elfmeterschiessen: null,
      sonderereignis: "abgebrochen",
    };
    const abandonedOver = async (
      state: FLSpielEditorBericht["state"],
      ergebnis_vorschlag = abandoned,
      elfmeterschiessen_in_gruppenphase = true,
    ) => (await editorOver({ ...VIEW, elfmeterschiessen_in_gruppenphase, spielbericht: { ...bericht(state, []), ergebnis_vorschlag } })).props;

    // The harm: the committee's match offered for „Übernehmen“, whose save is refused until the administrator types a
    // shoot-out that never took place; nothing saying the referee reported it abandoned, so the goals' 1:1 is typed as
    // its result; or, once a result stands, no press closing the report.
    it("says the abandonment in a season of shoot-outs, adopting it nowhere, and „Verwerfen“ once a result stands", async () => {
      const [proposed, differing, setAside] = [
        await abandonedOver("proposed"),
        await abandonedOver("differing"),
        await abandonedOver("set_aside"),
      ];

      const line = ADMIN_COPY.spiel.fromSpielbericht(
        COPY.shared.line([
          COPY.spielplan.score({ team1: 1, team2: 1 }, null),
          COPY.spielplan.sonderereignis.abgebrochen,
          COPY.spielplan.remarks,
        ]),
      );
      const offered = ({ adoption }: typeof proposed) => [adoption?.text, adoption?.differing, adoption?.adoptable];
      expect([offered(proposed), offered(differing), setAside.spielbericht.setAside]).toStrictEqual([
        [line, false, false],
        [line, true, false],
        COPY.shared.line([line, COPY.shared.toast.done.discard]),
      ]);
    });

    // The harm: a proposal the save takes withheld, so its cards never reach the public page.
    it.each([
      { reads: "in a season of draws", vorschlag: abandoned, elfmeterschiessen: false },
      { reads: "with its shoot-out", vorschlag: { ...abandoned, elfmeterschiessen: { team1: 4, team2: 3 } }, elfmeterschiessen: true },
    ])("offers „Übernehmen“ on one $reads", async ({ vorschlag, elfmeterschiessen }) => {
      expect((await abandonedOver("proposed", vorschlag, elfmeterschiessen)).adoption?.adoptable).toBe(true);
    });
  });

  // The harm: a save that sends no report's version sets nothing aside, so a result unlike the report leaves its task
  // open on the Übersicht for good.
  it("hands the save the version of the report it shows, and none where none stands", async () => {
    expect([(await reportOver("set_aside")).showsBericht, (await editorOver(VIEW)).props.showsBericht]).toStrictEqual([2, null]);
  });
});

describe("the match editor before its season's start", () => {
  // The harm: an event the write refuses before the start offered as a choice, so the save fails only once it is made.
  it("closes the events that record the match and leaves a call-off and a strike-out open", async () => {
    const editor = await editorOver({ ...VIEW, saison_begun: false });

    expect(editor.props.begun).toBe(false);
    expect(editor.props.sonderereignisse.filter(({ isDisabled }) => isDisabled === true).map(({ id }) => id)).toStrictEqual([
      "nichtantreten_team1",
      "nichtantreten_team2",
      "abgebrochen",
      "spielverlust_team1",
      "spielverlust_team2",
    ]);
  });
});

describe("the booked referee", () => {
  const schiedsrichterId = "64b000000000000000000005";
  const booked: FLSpieleAdminSingleResponse = {
    ...VIEW,
    spiel: { ...VIEW.spiel, schiedsrichter: { schiedsrichter_id: schiedsrichterId, name: "Kiefer", payment: 25 } },
    schiedsrichter: [{ id: schiedsrichterId, name: "Kiefer", default_payment: 25, refusal: { reason: "without_schein" } }],
  };

  // The harm: a booking the next save moving the match's day would refuse stays unseen until then; or a played match is
  // flagged for a licence lapsed since, which no save judges any more.
  it("carries the picker's note on a match still to be played, an abandoned one without a result included, and none once played", async () => {
    const notes = [];
    for (const spiel of [
      booked.spiel,
      { ...booked.spiel, sonderereignis: "abgebrochen" as const },
      { ...booked.spiel, ergebnis: "1:0" },
      { ...booked.spiel, sonderereignis: "ausgefallen" as const },
    ]) {
      notes.push((await editorOver({ ...booked, spiel })).props.bookedRefusal);
    }

    expect(notes).toStrictEqual([COPY.shared.state.withoutSchein, COPY.shared.state.withoutSchein, undefined, undefined]);
  });

  // The harm: a match-day stand-in's agreement the league cannot enter, so the match reads unconfirmed; or the act
  // offered where a pass will still ask the referee, whose request mail the entry would then forestall.
  it.each([
    [true, null],
    [false, null],
    [true, "abgebrochen"],
  ] as const)(
    "is offered „Zusage eintragen“ without a request where the read serves it so: %s, on the event %s",
    async (enterable, sonderereignis) => {
      const spiel = { ...booked.spiel, sonderereignis };
      const row = (await editorOver({ ...booked, spiel, stand_in_enterable: enterable })).props.answers.find(
        ({ id }) => id === "schiedsrichter",
      );

      const act = row?.acts?.props as { parties?: { id: string }[]; run?: unknown } | undefined;
      expect([
        row?.line === SERVER_COPY.overview.withoutRequest,
        act?.run === enterStandInZusage,
        act?.parties?.map(({ id }) => id),
      ]).toStrictEqual(enterable ? [true, true, [SPIEL_ID]] : [false, false, undefined]);
    },
  );
});

describe("the match editor's answers", () => {
  const ansetzung = { date: "2026-11-14", time: "16:00:00" };
  const row = (
    state: FLSpielbestaetigungEditorRow["state"],
    fields: Partial<FLSpielbestaetigungEditorRow> = {},
  ): FLSpielbestaetigungEditorRow => ({
    id: "64b000000000000000000010",
    party: { kind: "team", team_id: TEAM1 },
    ansetzung,
    due_by: "2026-11-10",
    lapsed_on: null,
    asked_at: "2026-11-03",
    answer: null,
    state,
    enterable: false,
    vorschlag_open: null,
    ...fields,
  });
  const agreement = {
    kind: "agreed" as const,
    at: "2026-11-05",
    by: { kind: "kontakt" as const, seat: "trainer" as const },
    vorschlag: null,
    reason: null,
  };
  const notAsked = { chip: { tone: "warn", label: COPY.template.open }, line: SERVER_COPY.overview.notAsked };
  const lapsed = { tone: "neutral", label: COPY.shared.state.expired };
  const missing = SERVER_COPY.overview.missing(COPY.spielplan.answer);
  const agreed = { tone: "success", label: COPY.shared.state.agreed };

  // The harm: an answer drawn in a state its party's row is not in: open where the backend lets the party answer
  // nothing more, lapsed or not asked where the party answered, so the league chases or trusts the wrong club.
  it.each([
    {
      reads: "lapsed",
      rows: [row("expired", { lapsed_on: "2026-11-10" })],
      // The day it lapsed on, as every other page under that chip says, not a day still to come.
      shown: { chip: lapsed, line: COPY.shared.onDay("2026-11-10") },
    },
    // An exit or a decision ended it before its deadline, which it never lapsed on.
    { reads: "ended on no day", rows: [row("expired")], shown: { chip: lapsed, line: missing } },
    {
      reads: "in time",
      rows: [row("valid")],
      shown: { chip: { tone: "warn", label: missing }, line: COPY.shared.answerBy("2026-11-10") },
    },
    {
      reads: "agreed, its row closed at the kick-off",
      rows: [row("agreed", { answer: agreement })],
      shown: { chip: agreed, line: { record: "05.11.2026" } },
    },
    {
      // The fixture counts it as agreed, but read so, the club would have agreed to the date it declined.
      reads: "agreed by its discarded proposal",
      rows: [
        row("agreed", {
          answer: { ...agreement, kind: "declined", vorschlag: { date: "2026-11-21", time: "16:00:00" } },
        }),
      ],
      shown: {
        chip: { tone: "success", label: COPY.shared.state.kept },
        line: ADMIN_COPY.actionLog.action["spielbestaetigung.vorschlag_discarded"],
      },
    },
    {
      // Newer than the agreement under it, which was about the slot the match has left.
      reads: "about a slot the match has left",
      rows: [row("invalid"), row("agreed", { answer: agreement })],
      shown: notAsked,
    },
    {
      // Moved since it agreed: the answer is about its old slot alone, which „not asked“ would hide.
      reads: "answered about a slot the match has left",
      rows: [row("invalid", { ansetzung: { ...ansetzung, date: "2026-11-07", time: "15:00:00" }, answer: agreement })],
      shown: { chip: agreed, line: SERVER_COPY.saison.labelled(COPY.shared.facts.before, COPY.spielplan.when("2026-11-07", "15:00:00")) },
    },
    {
      // Everybody is asked afresh, so an answer given before the call-off binds nobody to the match.
      reads: "answered before a call-off since undone",
      rows: [row("cancelled", { answer: agreement })],
      shown: notAsked,
    },
    // Minted while the club held no confirmed seat, so no mail asked it: chased for an answer, it has no link to give one.
    { reads: "in time that nobody could be mailed on", rows: [row("valid", { asked_at: null })], shown: notAsked },
    // Lapsed the same way: read as silence, the league would enter a Zusage for people who do not exist.
    {
      reads: "lapsed that nobody could be mailed on",
      rows: [row("expired", { asked_at: null, lapsed_on: "2026-11-10" })],
      shown: notAsked,
    },
  ])("draws the first club's newest row $reads by the state it reads as", async ({ rows, shown }) => {
    const editor = await editorOver({ ...VIEW, spielbestaetigungen: rows });

    const [first] = editor.props.answers;
    expect({ chip: first?.chip, line: first?.line }).toStrictEqual(shown);
  });

  // The harm: the one trace of an agreement given by telephone stays unread when its club later denies the call.
  it("gives an agreement the league entered the reason it was entered with", async () => {
    const answer = { ...agreement, by: { kind: "admin" as const }, reason: "Telefonisch zugesagt" };
    const editor = await editorOver({ ...VIEW, spielbestaetigungen: [row("agreed", { answer })] });

    const [first] = editor.props.answers;
    expect([first?.chip, first?.line, first?.reason]).toStrictEqual([
      agreed,
      ADMIN_COPY.spiel.enteredByLeague,
      { record: "Telefonisch zugesagt" },
    ]);
  });

  // The harm: a referee, whom the clubs' deadline does not bind, drawn as due or lapsed on it, so the league chases
  // them days early.
  it.each([
    { reads: "in time", fields: { state: "valid" as const }, line: COPY.shared.answerBy("2026-11-14") },
    {
      reads: "lapsed",
      fields: { state: "expired" as const, lapsed_on: "2026-11-14" },
      line: COPY.shared.onDay("2026-11-14"),
    },
  ])("dates the referee's answer $reads by the slot's day", async ({ fields, line }) => {
    const schiedsrichterId = "64b000000000000000000005";
    const editor = await editorOver({
      ...VIEW,
      spiel: { ...VIEW.spiel, schiedsrichter: { schiedsrichter_id: schiedsrichterId, name: "Kiefer", payment: 25 } },
      spielbestaetigungen: [
        row("valid", { party: { kind: "schiedsrichter", schiedsrichter_id: schiedsrichterId }, due_by: "2026-11-14", ...fields }),
      ],
    });

    expect(editor.props.answers.find(({ id }) => id === "schiedsrichter")?.line).toStrictEqual(line);
  });

  // The harm: a decline empties the booking, so the league neither learns who declined nor why and books the same referee
  // again; a decline of a day the match has left, or one standing beside the next booking, keeps a willing one away; or a
  // decline is lost with its reason once its referee is retired, whom the read no longer names.
  it("names the referee who declined the slot the match holds, and why, until another is booked", async () => {
    const schiedsrichterId = "64b000000000000000000005";
    const declined = (slot: typeof ansetzung) =>
      row("declined", {
        party: { kind: "schiedsrichter", schiedsrichter_id: schiedsrichterId },
        ansetzung: slot,
        answer: { ...agreement, by: { kind: "schiedsrichter" }, kind: "declined", reason: "Klausur am selben Tag" },
      });
    const live = [{ id: schiedsrichterId, name: "Kiefer", default_payment: 25, refusal: null }];
    const schiedsrichterRowOver = async (spielbestaetigung: FLSpielbestaetigungEditorRow, booked: string | null, listed = live) => {
      const schiedsrichter = booked === null ? null : { schiedsrichter_id: "64b000000000000000000006", name: booked, payment: 25 };
      const editor = await editorOver({
        ...VIEW,
        spiel: { ...VIEW.spiel, schiedsrichter },
        schiedsrichter: listed,
        spielbestaetigungen: [spielbestaetigung],
      });
      return editor.props.answers.find(({ id }) => id === "schiedsrichter");
    };

    const shown = {
      id: "schiedsrichter",
      name: { record: "Kiefer" },
      chip: { tone: "danger", label: COPY.shared.state.declined },
      line: { record: "05.11.2026" },
      reason: { record: "Klausur am selben Tag" },
    };
    expect(await schiedsrichterRowOver(declined(ansetzung), null)).toStrictEqual(shown);
    expect(await schiedsrichterRowOver(declined(ansetzung), null, [])).toStrictEqual({ ...shown, name: COPY.shared.schiedsrichter });
    expect(await schiedsrichterRowOver(declined({ ...ansetzung, date: "2026-11-07" }), null)).toBeUndefined();
    expect((await schiedsrichterRowOver(declined(ansetzung), "Linde"))?.name).toStrictEqual({ record: "Linde" });
  });

  // The harm: a party drawn as owing an answer on a match an event ended, which takes none; or an answer a party gave
  // dropped with it, so the league loses what a club said of the match.
  it("keeps only the answers given on a match carrying any event", async () => {
    const schiedsrichterId = "64b000000000000000000005";
    const rows = [
      row("expired"),
      row("declined", { party: { kind: "team", team_id: TEAM2 }, answer: { ...agreement, kind: "declined" } }),
      row("agreed", { party: { kind: "schiedsrichter", schiedsrichter_id: schiedsrichterId }, answer: agreement }),
    ];
    for (const sonderereignis of Object.values(FLSonderereignis)) {
      const editor = await editorOver({
        ...VIEW,
        spiel: { ...VIEW.spiel, sonderereignis, schiedsrichter: { schiedsrichter_id: schiedsrichterId, name: "Kiefer", payment: 25 } },
        spielbestaetigungen: rows,
      });

      expect(
        editor.props.answers.map(({ id }) => id),
        sonderereignis,
      ).toStrictEqual(["team2", "schiedsrichter"]);
    }
  });

  // The harm: on the day a match is called off the page says nobody answered, over the stored answers of the very people
  // the league has to ring.
  it("draws the answers given before a call-off that stands, and no party that gave none", async () => {
    const schiedsrichterId = "64b000000000000000000005";
    const rows = [
      row("cancelled", { answer: agreement }),
      row("cancelled", { party: { kind: "team", team_id: TEAM2 }, answer: { ...agreement, kind: "declined", reason: "Klassenfahrt" } }),
      row("cancelled", { party: { kind: "schiedsrichter", schiedsrichter_id: schiedsrichterId } }),
    ];
    const editor = await editorOver({
      ...VIEW,
      spiel: {
        ...VIEW.spiel,
        sonderereignis: "ausgefallen",
        schiedsrichter: { schiedsrichter_id: schiedsrichterId, name: "Kiefer", payment: 25 },
      },
      spielbestaetigungen: rows,
    });

    expect(editor.props.answers.map(({ id, chip, line, reason }) => ({ id, chip, line, reason }))).toStrictEqual([
      { id: "team1", chip: agreed, line: { record: "05.11.2026" }, reason: undefined },
      {
        id: "team2",
        chip: { tone: "danger", label: COPY.shared.state.declined },
        line: { record: "05.11.2026" },
        reason: { record: "Klassenfahrt" },
      },
    ]);
  });

  // The harm: a party a finished season's match never asked drawn as „Offen · Noch nicht angefragt“, a request that
  // can no longer come; or an answer given or lapsed dropped with it, so the league loses the match's record.
  it("keeps only the answers given or lapsed on a finished season's match", async () => {
    const rows = [row("expired", { lapsed_on: "2026-11-10" }), row("cancelled", { party: { kind: "team", team_id: TEAM2 } })];
    const editor = await editorOver({ ...VIEW, saison_status: "past", spielbestaetigungen: rows });

    expect(editor.props.answers.map(({ id }) => id)).toStrictEqual(["team1"]);
  });

  // The harm: a played match's „Offen“ names a task nobody has and no pass will start; or the stand-in's row goes with it,
  // whose Zusage only the league can enter.
  it("leaves a party never asked out of a match holding its result, and keeps its stand-in", async () => {
    const schiedsrichter = { schiedsrichter_id: "64b000000000000000000005", name: "Kiefer", payment: 25 };
    const editor = await editorOver({
      ...VIEW,
      spiel: { ...VIEW.spiel, ergebnis: "1:0", schiedsrichter },
      stand_in_enterable: true,
      spielbestaetigungen: [row("agreed", { party: { kind: "team", team_id: TEAM2 }, answer: agreement })],
    });

    expect(editor.props.answers.map(({ id }) => id)).toStrictEqual(["team2", "schiedsrichter"]);
  });

  const vorschlag = { date: "2026-11-21", time: "16:00:00" };
  const actRows = [
    row("declined", {
      id: "64b000000000000000000011",
      answer: { ...agreement, kind: "declined", vorschlag },
      vorschlag_open: vorschlag,
    }),
    row("expired", { id: "64b000000000000000000012", party: { kind: "team", team_id: TEAM2 }, lapsed_on: "2026-11-10", enterable: true }),
  ];

  const drawnActs = async (unsaved = false) => {
    const editor = await editorOver({ ...VIEW, spielbestaetigungen: actRows });
    renderUnderNext(
      // The editor's own lock, which it provides while its draft holds a change.
      <DraftUnsaved value={unsaved ? COPY.template.draftUnsaved : undefined}>
        <AnswerRows
          label={ADMIN_COPY.confirmations}
          rows={editor.props.answers}
          empty={{ kind: "none", plural: ADMIN_COPY.confirmations }}
        />
      </DraftUnsaved>,
    );
    return { editor, buttons: screen.getAllByRole("button") };
  };

  // The harm: an act offered on the Übersicht and missing here leaves the league unable to answer from the match, and one
  // offered on a finished season is refused only once pressed.
  it("offers a club's proposal „Übernehmen“ and „Verwerfen“ and a lapsed party „Zusage eintragen“, and a finished season's match neither", async () => {
    const { editor, buttons } = await drawnActs();

    const zusage = COPY.shared.withObject(ADMIN_COPY.overview.zusage, "enter");
    expect(buttons.map((button) => button.textContent)).toStrictEqual([COPY.shared.verb.adopt, COPY.shared.verb.discard, zusage]);
    // Each act writes the row it stands on.
    const [proposed, lapsed] = editor.props.answers.map(({ acts }) => acts?.props as { id?: string; parties?: { id: string }[] });
    expect([proposed?.id, lapsed?.parties?.map(({ id }) => id)]).toStrictEqual(["64b000000000000000000011", ["64b000000000000000000012"]]);

    const closed = await editorOver({ ...VIEW, saison_status: "past", spielbestaetigungen: actRows });
    expect(closed.props.answers.map(({ acts }) => acts)).toStrictEqual([undefined, undefined]);
  });

  // The harm: a press that moves a match and mails the other club and the referee, made without having read why.
  it("gives the questions before „Übernehmen“ and „Verwerfen“ the club's reason alike", async () => {
    const answer = { ...agreement, kind: "declined" as const, vorschlag, reason: "Klassenfahrt" };
    const editor = await editorOver({ ...VIEW, spielbestaetigungen: [row("declined", { answer, vorschlag_open: vorschlag })] });

    type Asked = { facts: { label: string; value: unknown }[] };
    const asked = editor.props.answers[0]?.acts?.props as { adopt: Asked; discard: Asked };
    const reason = { label: COPY.shared.reason, value: { record: "Klassenfahrt" } };
    expect([asked.adopt, asked.discard].map(({ facts }) => facts.at(-1))).toStrictEqual([reason, reason]);
  });

  // The harm: „Übernehmen“ pressed over unsaved changes moves the match, and the draft's save is then turned away as
  // stale, as every act in an editor would leave it.
  it("locks each act while the editor's draft holds unsaved changes", async () => {
    const { buttons } = await drawnActs(true);

    expect(buttons.map((button) => button.getAttribute("aria-disabled"))).toStrictEqual(["true", "true", "true"]);
  });
});
