import { beforeEach, describe, expect, it, vi } from "vitest";

import { configDouble } from "@/test-support/authDoubles";

import { COPY } from "../copy/shared";
import { dayOf, formatDayAndTime, timeOf } from "../format";
import { ROUTES } from "../routes";
import { SERVER_COPY } from "../serverCopy";

/** The host's settings, naming no account of the league's unless a case sets one. */
const CONFIG = configDouble();
const settings = CONFIG.frontend_config as { KOSTENBEITRAG_IBAN?: string };

vi.doMock("@/core/config", () => CONFIG);

const { renderMail } = await import("./emailShell");
const { mailFor } = await import("./mailKinds");

beforeEach(() => {
  delete settings.KOSTENBEITRAG_IBAN;
});

const WORDS = SERVER_COPY.mail.spiel;

type Slot = { team1: string; team2: string; date: string; time: string };

/** A fixture's pairing and moment in the words the builder sets them in, so a case compares with the entry itself. */
const paarung = ({ team1, team2 }: Slot) => COPY.page.spiel({ record: team1 }, { record: team2 });
const moment = ({ date, time }: Slot) => ({ strong: formatDayAndTime(dayOf(date), timeOf(time)) });

const ORIGIN = "http://localhost:3000";

const REQUEST = {
  kind: "spiel_request",
  team: "Goethe-Gymnasium",
  team_id: "6890a1b2c3d4e5f607000001",
  saison_id: "2026",
  spiel_nr: 35,
  deadline: "2026-11-13",
  kostenbeitrag_mietpreis: 40,
  kostenbeitrag_payment: null,
  kostenbeitrag_due_on: "2026-11-13",
  moved_from: null,
  reinstated: false,
  asked_again: true,
} as const;

describe("the fixture request", () => {
  const data = {
    team: "Goethe-Gymnasium",
    team_id: "6890a1b2c3d4e5f607000001",
    saison_id: "2026",
    spiel_nr: 35,
    ansetzung: { team1: "Ernst-Reuter-Schule", team2: "Goethe-Gymnasium", date: "2026-11-20", time: "14:30:00", spielort: null },
    deadline: "2026-11-13",
    kostenbeitrag_mietpreis: 42.5,
    kostenbeitrag_payment: 10,
    kostenbeitrag_due_on: "2026-11-13",
    moved_from: null,
    reinstated: false,
    asked_again: false,
  };

  /* The request carries no link: the club answers on its own Übersicht, signed in. Built from a token the hand-out no
     longer mints, it would throw at the drain and no club would hear of its fixture, with nothing else failing. */
  it("leads to the team's Übersicht on the serving origin with no token handed out", () => {
    const request = { kind: "spiel_request", ...data } as const;
    const mail = mailFor("spiel_request", request, { token: null, secret: null, origin: `${ORIGIN}/` });

    expect(mail.button?.href).toBe(`${ORIGIN}${ROUTES.teamOverview.path(data.team_id, data.saison_id)}`);
  });

  /* A cost left out, a half rounded, or an unbooked referee's fee read as nothing owed, is noticed only by a team that
     asks; a sum stated while the fee is open is a sum the team underpays. */
  it.each([
    {
      kind: "spiel_request" as const,
      of: "a booked referee's fee, and their sum",
      payment: 10,
      fee: [
        { label: WORDS.costs.payment, value: "10,00\u00A0€" },
        { label: WORDS.costs.total, value: "77,50\u00A0€" },
      ],
    },
    {
      kind: "spiel_reminder" as const,
      of: "a fee still open, and no sum",
      payment: null,
      fee: [{ label: WORDS.costs.payment, value: WORDS.costs.unsettled }],
    },
  ])("states the Kostenbeitrag, the team's half of an odd rent and of $of, due on one day, in a $kind", ({ kind, payment, fee }) => {
    const mail = mailFor(kind, { ...data, kind, kostenbeitrag_payment: payment }, { token: null, secret: null, origin: ORIGIN });
    const block = mail.block;
    const facts = block !== undefined && "facts" in block ? block.facts : [];

    expect(facts.slice(-(fee.length + 3))).toStrictEqual([
      { label: WORDS.costs.kostenbeitrag, value: "25,00\u00A0€" },
      { label: WORDS.costs.mietpreis, value: "42,50\u00A0€" },
      ...fee,
      { label: WORDS.costs.dueOn, value: "13. November 2026" },
    ]);
  });

  /* Left out, a team reads what it owes and not whom to pay, or pays from a pupil's account the league cannot place;
     shown with no account set, a request names none. */
  it("names the league's account and the transfer's reference in a request exactly while the host sets one", () => {
    const facts = () => {
      const block = mailFor("spiel_request", { ...data, kind: "spiel_request" }, { token: null, secret: null, origin: ORIGIN }).block;
      return block !== undefined && "facts" in block ? block.facts : [];
    };

    expect(facts().at(-1)?.label).toBe(WORDS.costs.dueOn);
    settings.KOSTENBEITRAG_IBAN = "XX00 MADE UP FOR THIS TEST";
    expect(facts().slice(-2)).toStrictEqual([
      { label: WORDS.costs.transferTo, value: WORDS.costs.account("XX00 MADE UP FOR THIS TEST") },
      { label: WORDS.costs.reference, value: "Goethe-Gymnasium, Spiel 35" },
    ]);
  });

  /* Left out, a team that has paid reads the costs of a fixture called off and dated again as a second demand. */
  it("says what the team has paid counts on a request asking again", () => {
    const request = { kind: "spiel_request", ...data, asked_again: true } as const;
    const mail = mailFor("spiel_request", request, { token: null, secret: null, origin: ORIGIN });

    expect(mail.afterBlock?.flat()).toContain(WORDS.costs.paidCounts);
  });
});

describe("the Einteilung", () => {
  /* Told only that they referee the match, a referee takes it for settled; without the weekday or the match's own fee
     they answer for a day and a sum the mail leaves out. */
  it("asks for the answer in its opening, and names the weekday and this match's fee", () => {
    const ansetzung = { team1: "Ernst-Reuter-Schule", team2: "Goethe-Gymnasium", date: "2026-11-20", time: "14:30:00", spielort: "Halle Nord" };
    const mail = mailFor(
      "spiel_einteilung",
      { kind: "spiel_einteilung", ansetzung, payment: 50, moved_from: null, reinstated: false },
      { token: null, secret: null, origin: ORIGIN },
    );

    expect(mail.paragraphs).toStrictEqual([[WORDS.booked(paarung(ansetzung)), WORDS.sayYesOrNo]]);
    expect(mail.block).toStrictEqual({
      title: paarung(ansetzung),
      facts: [
        { label: COPY.spielplan.fact.date, value: "Freitag, 20. November 2026" },
        { label: COPY.spielplan.fact.time, value: "14:30" },
        { label: COPY.spielplan.fact.spielort, value: "Halle Nord" },
        { label: COPY.shared.payment, value: "50,00\u00A0€" },
      ],
    });
  });
});

/* Told a void request in place of a move, or the reverse, a staying referee reads that they no longer referee, or a
   club waits at the slot it left. */
describe("the notice of a move", () => {
  const left = { team1: "Ernst-Reuter-Schule", team2: "Goethe-Gymnasium", date: "2026-11-20", time: "14:30:00" };
  const next = { ...left, date: "2026-11-27", spielort: "Halle Nord" };
  const request = { ...REQUEST, moved_from: left };

  it("tells a staying party of the move, promising nothing, where the fixture holds no new slot", () => {
    const mail = mailFor(
      "spiel_moved",
      { kind: "spiel_moved", appointment: left, moved_to: null, stays: true },
      { token: null, secret: null, origin: ORIGIN },
    );

    expect(mail.subjectLine).toBe(WORDS.movedFromSubject(dayOf(left.date)));
    expect(mail.paragraphs).toStrictEqual([[WORDS.moved(paarung(left))]]);
    expect(mail.afterBlock).toBeUndefined();
  });

  it("tells a club taken off the fixture that its request no longer holds", () => {
    const mail = mailFor(
      "spiel_moved",
      { kind: "spiel_moved", appointment: left, moved_to: null, stays: false },
      { token: null, secret: null, origin: ORIGIN },
    );

    expect(mail.subjectLine).toBe(WORDS.voidSubject(dayOf(left.date)));
    expect(mail.paragraphs).toStrictEqual([[WORDS.void(paarung(left), moment(left).strong)]]);
  });

  /* The day and the hour the reader knows stand unchanged beside it, so a ground not marked new sends them to the old one. */
  it("marks the ground as new where the move changed nothing else", () => {
    const sameHour = { ...next, date: left.date };
    const mail = mailFor(
      "spiel_moved",
      { kind: "spiel_moved", appointment: left, moved_to: sameHour, stays: true },
      { token: null, secret: null, origin: ORIGIN },
    );
    const block = mail.block;
    const facts = block !== undefined && "facts" in block ? block.facts : [];

    expect(facts).toContainEqual({ label: WORDS.newSpielort, value: "Halle Nord" });
    expect(mail.subjectLine, "the day already known is announced as a new one").toBe(WORDS.movedFromSubject(dayOf(left.date)));
    expect(mail.paragraphs).toStrictEqual([[WORDS.moved(paarung(sameHour))]]);
    expect(mail.afterBlock).toBeUndefined();
  });

  /* A replacement or a bracket correction changes the sides and keeps the slot: worded as moved, the reader looks for a
     new day that does not exist. */
  it("words a new pairing at its slot as no move, in a request, an Einteilung and a notice", () => {
    const replaced = { ...left, team1: "Carl-Schurz-Schule", spielort: "Halle Nord" };
    const origin = { token: null, secret: null, origin: ORIGIN };
    const day = dayOf(replaced.date);
    // Each mail under the subject its kind gives a fixture nothing moved.
    const mails = [
      {
        subject: WORDS.requestSubject(day),
        more: [WORDS.costs.kostenbeitrag, WORDS.costs.mietpreis, WORDS.costs.payment, WORDS.costs.dueOn],
        mail: mailFor("spiel_request", { ...request, ansetzung: replaced }, origin),
      },
      {
        subject: WORDS.bookedSubject(day),
        more: [COPY.shared.payment],
        mail: mailFor(
          "spiel_einteilung",
          { kind: "spiel_einteilung", ansetzung: replaced, payment: 50, moved_from: left, reinstated: false },
          origin,
        ),
      },
      {
        subject: WORDS.keptSubject(day),
        more: [],
        mail: mailFor("spiel_moved", { kind: "spiel_moved", appointment: left, moved_to: replaced, stays: true }, origin),
      },
    ];

    for (const { subject, more, mail } of mails) {
      const block = mail.block;
      const labels = block !== undefined && "facts" in block ? block.facts.map((fact) => fact.label) : [];

      expect(mail.subjectLine).toBe(subject);
      // The slot named once, and beside it the pairing that held it: a „Neu“ row would repeat the moment left.
      expect(labels).toStrictEqual([
        COPY.spielplan.fact.date,
        COPY.spielplan.fact.time,
        COPY.shared.facts.before,
        COPY.spielplan.fact.spielort,
        ...more,
      ]);
      expect(JSON.stringify(mail)).toContain(left.team1);
      // The lead opens on the change the mail exists for, the new pairing at the slot it keeps.
      expect(mail.paragraphs[0][0]).toBe(WORDS.newPaarung(paarung(replaced)));
    }
  });

  /* The shell lowers a mail's first letter after „Hallo,“ unless the mail opens on a noun: a lead opening on the pairing
     loses that mark, and the first club's name would reach the reader lower-cased. */
  it("renders a moved fixture's lead with the pairing as the catalogue writes it, capital first, and both days with their weekday", () => {
    const mail = mailFor(
      "spiel_moved",
      { kind: "spiel_moved", appointment: left, moved_to: next, stays: true },
      { token: null, secret: null, origin: ORIGIN },
    );

    expect(renderMail(mail).text.split("\n")).toContain(WORDS.moved(paarung(next)));
    expect(mail.block).toMatchObject({
      facts: [{ value: "Freitag, 20. November 2026 um 14:30" }, { value: "Freitag, 27. November 2026 um 14:30" }, { value: next.spielort }],
    });
  });

  /* An hour moved on the same day is a move, whatever the sides did: its day alone names nothing new, and a reader of the
     subject comes at the old hour. */
  it("names the new hour in the subject of a move that keeps its day, in a request, an Einteilung and a notice", () => {
    const replaced = { ...left, team1: "Carl-Schurz-Schule", time: "16:00:00", spielort: "Halle Nord" };
    const origin = { token: null, secret: null, origin: ORIGIN };
    const mails = [
      mailFor("spiel_request", { ...request, ansetzung: replaced }, origin),
      mailFor("spiel_einteilung", { kind: "spiel_einteilung", ansetzung: replaced, payment: 50, moved_from: left, reinstated: false }, origin),
      mailFor("spiel_moved", { kind: "spiel_moved", appointment: left, moved_to: replaced, stays: true }, origin),
    ];

    for (const mail of mails) {
      expect(mail.subjectLine).toBe("Verlegt: Spiel am 20. November 2026 auf 16:00");
      expect(mail.paragraphs[0][0]).toBe(WORDS.moved(paarung(replaced)));
    }
  });
});

/* The season and the match are two words of one address: swapped, the one button opens no report. */
describe("the reminder of a missing report", () => {
  it("leads to the report's own page", () => {
    const ansetzung = { team1: "Ernst-Reuter-Schule", team2: "Goethe-Gymnasium", date: "2026-11-20", time: "14:30:00", spielort: null };
    const data = { kind: "bericht_reminder", spiel_id: "6890a1b2c3d4e5f607000002", saison_id: "2026", ansetzung } as const;
    const mail = mailFor("bericht_reminder", data, { token: null, secret: null, origin: ORIGIN });

    expect(mail.button?.href).toBe(`${ORIGIN}/area/schiedsrichter/2026/spielbericht/6890a1b2c3d4e5f607000002`);
  });
});

/* A no-show names the side that stayed away and counts the match for the other: swapped, the notice tells the club that
   turned up it forfeited. */
describe("the notice of a match that will not be played", () => {
  it("names the second side as the one that stayed away, and the first as the one the match counts for", () => {
    const appointment = { team1: "Ernst-Reuter-Schule", team2: "Goethe-Gymnasium", date: "2026-11-20", time: "14:30:00" };
    const mail = mailFor(
      "spiel_cancelled",
      { kind: "spiel_cancelled", appointment, sonderereignis: "nichtantreten_team2" },
      { token: null, secret: null, origin: ORIGIN },
    );

    expect(mail.paragraphs).toStrictEqual([
      [
        WORDS.cancelled.nichtantreten.lead({ record: appointment.team2 }, moment(appointment).strong),
        COPY.spielplan.sonderereignis.consequence.nichtantreten({ record: appointment.team1 }),
      ],
    ]);
  });
});

/* Read backwards, both clubs are told the league counts the match for the school it declared it lost for, and a result
   shown without its shoot-out reads as a draw. */
describe("the notice of a match the league declared lost", () => {
  it("names the side the match counts for, and the result before it and after", () => {
    const spiel = { team1: "Ernst-Reuter-Schule", team2: "Goethe-Gymnasium", date: "2026-11-20", time: "14:30:00" };
    const mail = mailFor(
      "spiel_awarded",
      {
        kind: "spiel_awarded",
        spiel_nr: 35,
        spiel,
        lost_by: "team2",
        before: { tore: { team1: 1, team2: 1 }, elfmeterschiessen: { team1: 4, team2: 6 } },
        after: { tore: { team1: 3, team2: 0 }, elfmeterschiessen: null },
      },
      { token: null, secret: null, origin: ORIGIN },
    );
    const block = mail.block;
    const facts = block !== undefined && "facts" in block ? block.facts : [];

    expect(mail.subjectLine).toBe(WORDS.awardedSubject(35, spiel.team1));
    expect(mail.paragraphs).toStrictEqual([[WORDS.awarded(paarung(spiel), spiel.team1)]]);
    expect(facts.slice(-2)).toStrictEqual([
      { label: COPY.shared.facts.before, value: COPY.spielplan.score({ team1: 1, team2: 1 }, { team1: 4, team2: 6 }) },
      { label: COPY.shared.facts.after, value: COPY.spielplan.score({ team1: 3, team2: 0 }, null) },
    ]);
    expect(mail.button).toBeUndefined();
  });
});

/* Without the match that caused it, a club whose result vanished cannot tell a correction from a fault, and without the
   result it cannot tell which match is meant. */
describe("the notice of a deleted result", () => {
  it("names the deleted result and the match whose change deleted it", () => {
    const spiel = { team1: "Ernst-Reuter-Schule", team2: "Goethe-Gymnasium", date: "2026-11-27", time: "14:30:00" };
    const mail = mailFor(
      "spiel_ergebnis_voided",
      {
        kind: "spiel_ergebnis_voided",
        spiel_nr: 62,
        spiel,
        voided: { tore: { team1: 2, team2: 1 }, elfmeterschiessen: null },
        caused_by_spiel_nr: 35,
      },
      { token: null, secret: null, origin: ORIGIN },
    );
    const block = mail.block;
    const facts = block !== undefined && "facts" in block ? block.facts : [];

    expect(mail.subjectLine).toBe(WORDS.voidedSubject(62));
    expect(mail.paragraphs).toStrictEqual([[WORDS.voided(paarung(spiel), 35)]]);
    expect(facts.at(-1)).toStrictEqual({ label: COPY.shared.facts.before, value: COPY.spielplan.score({ team1: 2, team2: 1 }, null) });
  });
});

/* Told only the date, a party that heard the match is off reads a second match, or stays away; the notice alone asks
   nothing, since nobody is asked about a match on its own day. */
describe("a call-off lifted", () => {
  it("opens on it in the notice, and ahead of the question in a request and an Einteilung", () => {
    const appointment = { team1: "Ernst-Reuter-Schule", team2: "Goethe-Gymnasium", date: "2026-11-20", time: "14:30:00" };
    const ansetzung = { ...appointment, spielort: "Halle Nord" };
    const handout = { token: null, secret: null, origin: ORIGIN };
    const notice = mailFor("spiel_reinstated", { kind: "spiel_reinstated", appointment }, handout);
    const request = mailFor("spiel_request", { ...REQUEST, ansetzung, reinstated: true }, handout);
    const einteilung = mailFor(
      "spiel_einteilung",
      { kind: "spiel_einteilung", ansetzung, payment: 50, moved_from: null, reinstated: true },
      handout,
    );
    const lead = WORDS.reinstated(paarung(appointment), moment(appointment).strong);

    for (const mail of [notice, request, einteilung]) expect(mail.subjectLine).toBe(WORDS.reinstatedSubject(dayOf(appointment.date)));
    expect(notice.paragraphs).toStrictEqual([[lead]]);
    expect(notice.button).toBeUndefined();
    expect(request.paragraphs).toStrictEqual([[lead, WORDS.confirmAsk({ record: REQUEST.team })]]);
    expect(einteilung.paragraphs).toStrictEqual([[lead, WORDS.sayYesOrNo]]);
  });
});

/* The opponent reads the open fixtures outside any season's page, so a row without its year names no day: a match row's
   short date reads the same in every season. */
describe("the notice of a club's exit", () => {
  const sides = { team1: "Ernst-Reuter-Schule", team2: "Goethe-Gymnasium" };

  it("dates each open fixture with its year, and an undated one by what is still to settle", () => {
    const mail = mailFor(
      "austritt_notice",
      {
        kind: "austritt_notice",
        team: "Goethe-Gymnasium",
        saison_id: "2027",
        spiele: [
          { ...sides, date: "2027-03-14", time: "15:30:00" },
          { ...sides, date: "2027-03-21", time: null },
          { ...sides, date: null, time: null },
        ],
      },
      { token: null, secret: null, origin: ORIGIN },
    );
    const block = mail.block;
    const labels = block !== undefined && "facts" in block ? block.facts.map((fact) => fact.label) : [];

    expect(labels).toStrictEqual(["14. März 2027 um 15:30", "21. März 2027", COPY.spielplan.when(null, null)]);
    // The lead, and under the list only that the matches will probably not be played: nothing mails the walkover, so a
    // sentence saying the league writes again is a promise nobody keeps.
    expect(mail.paragraphs).toStrictEqual([[expect.anything()]]);
    expect(mail.afterBlock).toStrictEqual([["Diese Spiele finden voraussichtlich nicht statt."]]);
  });

  // A plural over a list of one match is wrong German.
  it("speaks of one match in the singular", () => {
    const spiele = [{ ...sides, date: "2027-03-14", time: "15:30:00" }];
    const data = { kind: "austritt_notice", team: "Goethe-Gymnasium", saison_id: "2027", spiele } as const;
    const mail = mailFor("austritt_notice", data, { token: null, secret: null, origin: ORIGIN });

    expect(mail.afterBlock).toStrictEqual([["Dieses Spiel findet voraussichtlich nicht statt."]]);
  });
});

/* A club told it left without the route would read a disqualification as its own withdrawal, and a replacement dated
   by an exit nobody recorded would name a day that means nothing. */
describe("the departed club's own notice", () => {
  const data = { kind: "austritt_departed", team: "Goethe-Gymnasium", saison_id: "2027" } as const;
  const handout = { token: null, secret: null, origin: ORIGIN };

  it("names an exit's route and its day", () => {
    const mail = mailFor("austritt_departed", { ...data, austritt: { type: "disqualifikation", date: "2027-03-14" } }, handout);

    expect(mail.subjectLine).toBe(SERVER_COPY.mail.austrittNotice.subject(data.team));
    expect(mail.block).toStrictEqual({
      title: COPY.shared.austritt.disqualifikation.label,
      facts: [{ label: COPY.shared.facts.effectiveFrom, value: "14. März 2027" }],
    });
  });

  it("names neither for a replacement", () => {
    const mail = mailFor("austritt_departed", { ...data, austritt: null }, handout);

    const { lead, registrierungenDeleted } = SERVER_COPY.mail.austrittNotice;
    expect(mail.paragraphs).toStrictEqual([[lead(data.team, data.saison_id), registrierungenDeleted]]);
    expect(mail.block).toBeUndefined();
  });
});
