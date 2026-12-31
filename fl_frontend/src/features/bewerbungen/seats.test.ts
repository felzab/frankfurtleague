import { describe, expect, it } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";

import { seatsOf } from "./seats";

import type { FLBewerbung, FLBewerbungConfirmation, FLKontaktpersonAdmin } from "@/core/generated/client/types";

const person = (confirmedAt: string | null): FLKontaktpersonAdmin =>
  ({
    first_name: "Anke",
    last_name: "Koerner",
    email: "a@example.net",
    phone: "069 1",
    einwilligung: { confirmed_at: confirmedAt },
  }) as FLKontaktpersonAdmin;

const entry = (overrides: Partial<FLBewerbungConfirmation> = {}): FLBewerbungConfirmation => ({
  sent_at: "2026-11-01",
  deadline: "2026-11-15",
  declined_at: null,
  delivery: null,
  state: "valid",
  ...overrides,
});

function bewerbung(overrides: Partial<Pick<FLBewerbung, "status" | "kontakte" | "confirmations">>): FLBewerbung {
  return {
    status: "submitted",
    kontakte: { trainer: person(null), ansprechperson: person(null), stellvertretung: person(null), trainer_is_also: null },
    confirmations: { trainer: entry(), ansprechperson: entry(), stellvertretung: entry() },
    ...overrides,
  } as FLBewerbung;
}

const seat = (read: FLBewerbung, wanted: string, lapsesOn: string | null = null) =>
  seatsOf({ bewerbung: read, lapses_on: lapsesOn }, false).find((view) => view.seat === wanted);

describe("where a seat stands", () => {
  /* A Widerspruch and an erasure leave one empty seat, and only the first takes a new person: read as one, an
     administrator is offered a write the backend refuses, or none where it would take one. */
  it("parts a seat its person objected to from one an erasure emptied", () => {
    const read = bewerbung({
      kontakte: { trainer: person(null), ansprechperson: null, stellvertretung: null, trainer_is_also: null },
      confirmations: { trainer: entry(), ansprechperson: entry({ state: "declined", declined_at: "2026-11-03" }), stellvertretung: null },
    });

    expect(seat(read, "ansprechperson")?.state).toBe("declined");
    expect(seat(read, "stellvertretung")).toMatchObject({ state: "erased", day: null });
  });

  /* An empty Trainer's seat stores the same nulls whether an erasure emptied it or nobody was ever named: marked erased, a
     school that has no Trainer yet reads as one whose Trainer was deleted. */
  it("marks an empty signatory's seat as erased, and an empty Trainer's not", () => {
    const read = bewerbung({
      kontakte: { trainer: null, ansprechperson: null, stellvertretung: person(null), trainer_is_also: null },
      confirmations: { trainer: null, ansprechperson: null, stellvertretung: entry() },
    });

    expect(seat(read, "trainer")?.chips).toStrictEqual([]);
    expect(seat(read, "ansprechperson")?.chips.map(({ label }) => label)).toStrictEqual([COPY.shared.state.erased]);
  });

  /* The other signatory's day ends the whole application: named by its own fresh link's day, a person still in time by
     their row finds the application erased. */
  it("dates a waiting signatory by the application's last day, and a Trainer alone by their own link's", () => {
    const fresh = entry({ deadline: "2026-11-20" });
    const read = bewerbung({ confirmations: { trainer: fresh, ansprechperson: fresh, stellvertretung: entry() } });

    expect(seat(read, "ansprechperson", "2026-11-15")?.day).toBe(COPY.shared.answerBy("2026-11-15"));
    expect(seat(read, "trainer", "2026-11-15")?.day).toBe(COPY.shared.answerBy("2026-11-20"));
  });

  it("adds a chip where the seat's last mail met trouble", () => {
    const read = bewerbung({
      confirmations: {
        trainer: entry({ delivery: { state: "abandoned", delivery: null, undeliverable: true } }),
        ansprechperson: entry(),
        stellvertretung: entry(),
      },
    });

    expect(seat(read, "trainer")?.chips.map(({ label }) => label)).toStrictEqual([
      COPY.shared.state.unconfirmed,
      ADMIN_COPY.delivery.abandoned,
    ]);
  });
});

describe("one person on two seats", () => {
  /* Two rows would offer two links for one answer, and name a person twice on a page saying who they are. */
  it("stands once, at the seat beside the Trainer's, naming both", () => {
    const kontakte = {
      trainer: person(null),
      ansprechperson: person(null),
      stellvertretung: person(null),
      trainer_is_also: "ansprechperson",
    } as const;

    const rows = seatsOf({ bewerbung: bewerbung({ kontakte }), lapses_on: null }, false);

    expect(rows.map((row) => row.seat)).toStrictEqual(["trainer", "stellvertretung"]);
    expect(rows[0]?.seats).toStrictEqual(["ansprechperson", "trainer"]);
  });
});
