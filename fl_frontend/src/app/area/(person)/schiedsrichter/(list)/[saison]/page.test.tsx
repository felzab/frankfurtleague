import { describe, expect, it } from "vitest";

import { KONTAKT_LINK } from "@/core/brand";
import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { serveBackend } from "@/test-support/backend";
import { signedInRequest } from "@/test-support/session";
import { SPIEL } from "@/test-support/spielFixtures";

import type { FLAccountSchiedsrichterEinwilligung, FLSchiedsrichterSpiel } from "@/core/generated/client/types";
import type { CalloutProps } from "@/kit/Callout";
import type { ChipProps } from "@/kit/Chip";
import type { ReactElement } from "react";

type Held = Pick<FLAccountSchiedsrichterEinwilligung, "givable" | "schein_expires_on"> & { einwilligung: { whatsapp: boolean } };
const SEEN: Held = { givable: true, schein_expires_on: "2126-12-31", einwilligung: { whatsapp: false } };
const held = { spiele: [] as FLSchiedsrichterSpiel[], records: [SEEN] };

const SAISON_2027 = { id: "2027", start_date: "2026-09-01", end_date: "2027-07-31" };

serveBackend(({ method, path }) => {
  if (method !== "GET") return undefined;
  if (path === "/schiedsrichter/self/saisons") return { saisons: [SAISON_2027] };
  if (path === "/saisons/frame") return { active_saison_id: "2027", saisons: [SAISON_2027] };
  if (path === "/schiedsrichter/self/saisons/2027/spiele") return { saison_id: "2027", spiele: held.spiele };
  if (path === "/account/einwilligungen") return { schiedsrichter: held.records };
  return undefined;
});
// A referee, signed in by a typed code.
signedInRequest({ email: "pia@example.org", records: { schiedsrichter: [{ schiedsrichter_id: "5f00000000000000000000ee" }] } });
const { SchiedsrichterOverview } = await import("./SchiedsrichterOverview");

/** A booking still to answer, a fixture to come of the group phase's first matchday; each case moves what it is about. */
const spiel = (overrides: Partial<FLSchiedsrichterSpiel>): FLSchiedsrichterSpiel => ({
  ...SPIEL,
  spieltag_position: 1,
  count_spieltage_in_phase: 3,
  date: "2026-11-17",
  time: "17:00",
  spielbestaetigung_id: "5f0000000000000000000b01",
  state: "valid",
  officiates: true,
  past: false,
  submitted_at: null,
  reportable: false,
  bericht_owed: false,
  version: 1,
  ...overrides,
});

type OpenRow = { href?: string; chip?: ChipProps; acts?: ReactElement<{ id: string }> };
type ListedRow = { id: string; href?: string; chip?: ChipProps };

async function drawnOf(...spiele: readonly FLSchiedsrichterSpiel[]): Promise<{ open: readonly OpenRow[]; listed: readonly ListedRow[] }> {
  held.spiele = [...spiele];
  type Drawn = [ReactElement<{ rows: OpenRow[] }>, ReactElement<{ groups?: ReadonlyArray<{ spiel: ListedRow }> }>];
  const page = (await SchiedsrichterOverview({ saison: "2027" })) as ReactElement<{ children: Drawn }>;
  const [card, list] = page.props.children;
  // The games' blocks, or the empty state where there are none, which holds no `groups`.
  return { open: card.props.rows, listed: (list.props.groups ?? []).map((group) => group.spiel) };
}

/* Without a licence seen the league books the referee nowhere, so no season stands and the cards say „Nichts offen.“ while
   the referee alone could end the wait. */
describe("the callout", () => {
  const calloutOf = async (saison: string | null, ...records: Held[]) => {
    held.records = records;
    const page = (await SchiedsrichterOverview({ saison })) as ReactElement<{ callout: CalloutProps | null }>;
    return page.props.callout;
  };

  it("asks for the licence while the live record's is unseen or has run out, else says where to turn on a match's day", async () => {
    const unseen = { ...SEEN, schein_expires_on: null };
    const titleOf = async (saison: string | null, ...records: Held[]) => (await calloutOf(saison, ...records))?.title;

    const { schein } = SERVER_COPY.area.schiedsrichter;
    expect([
      await titleOf(null, unseen),
      await titleOf("2027", unseen),
      await titleOf("2027", { ...unseen, schein_expires_on: "2020-12-31" }),
      await titleOf("2027", { ...unseen, givable: false }, SEEN),
    ]).toStrictEqual([schein, schein, schein, AREA_COPY.spielTrouble.title]);
  });

  // The harm: a referee pointed to a group they never joined, or past the one they are in, finds nobody there on the day.
  it("names the WhatsApp group to a referee who allowed it, else the league's mailbox", async () => {
    const allowed = await calloutOf("2027", { ...SEEN, einwilligung: { whatsapp: true } });
    const refused = await calloutOf("2027", SEEN);
    // Retired, their record's consent stands, and they have left the group.
    const retired = await calloutOf("2027", { ...SEEN, einwilligung: { whatsapp: true }, givable: false }, SEEN);
    expect([allowed?.text, refused?.text, retired?.text]).toStrictEqual([
      [AREA_COPY.spielTrouble.inSchiedsrichterGroup],
      AREA_COPY.spielTrouble.byMail(KONTAKT_LINK),
      AREA_COPY.spielTrouble.byMail(KONTAKT_LINK),
    ]);
  });
});

describe("a game's answers", () => {
  /* An answer posted for another row books or frees the referee on a game they never pressed, and only the
     administrator's list would show it. */
  it("post each open booking's own row, in the „Termine“ card", async () => {
    const { open } = await drawnOf(
      spiel({ id: "5f0000000000000000000001", spielbestaetigung_id: "5f0000000000000000000b01" }),
      spiel({ id: "5f0000000000000000000002", spielbestaetigung_id: "5f0000000000000000000b02" }),
    );
    expect(open.map(({ acts }) => acts?.props.id)).toStrictEqual(["5f0000000000000000000b01", "5f0000000000000000000b02"]);
  });

  /* The backend refuses a second answer and one from the game's kick-off, so a row offering them anyway only ever answers
     with a refusal, on a press the referee believes counted. */
  it("stand on no answered, ended or past booking", async () => {
    const { open, listed } = await drawnOf(
      spiel({ state: "agreed" }),
      spiel({ state: "declined" }),
      spiel({ state: "expired", past: true }),
      spiel({ state: "invalid" }),
      spiel({ state: "cancelled" }),
      spiel({ state: null, spielbestaetigung_id: null }),
      spiel({ state: "valid", past: true }),
    );
    expect(open).toStrictEqual([]);
    // Every game stands in the list all the same.
    expect(listed).toHaveLength(7);
  });

  // The harm: „Vorläufig“, the clubs' own question, hides the one the referee is asked.
  it("read „Antwort fehlt“ over the clubs' „Vorläufig“, which a game asking the referee nothing keeps", async () => {
    const { listed } = await drawnOf(
      spiel({ ansetzung_confirmed: false }),
      spiel({ ansetzung_confirmed: false, state: null, spielbestaetigung_id: null }),
    );
    expect(listed.map(({ chip }) => chip?.label)).toStrictEqual([
      SERVER_COPY.overview.missing(COPY.spielplan.answer),
      COPY.spielplan.provisional,
    ]);
  });
});

/* One match, one word: a list naming the event otherwise reads as a second thing that happened, and read by its booking
   alone, a called-off game draws nothing and a no-show asks for a report of a game nobody played. */
describe("a game something befell", () => {
  it("carries the event's own chip, as the Spielplan's row does, whatever the booking says", async () => {
    const { listed } = await drawnOf(
      spiel({ id: "5f0000000000000000000001", state: "cancelled", sonderereignis: "ausgefallen" }),
      spiel({ id: "5f0000000000000000000002", state: "agreed", past: true, sonderereignis: "nichtantreten_team2" }),
    );

    const words = COPY.spielplan.sonderereignis;
    expect(listed.map(({ chip }) => chip)).toStrictEqual([
      { tone: "danger", label: words.ausgefallen },
      { tone: "danger", label: words.nichtantretenChip, spoken: words.nichtantreten({ record: "Eiche" }) },
    ]);
  });
});

/* The pass mailed the referee „Du pfeifst … nicht mehr“ once a club left by the game's day: read by its booking, the row
   would say „Zugesagt“ or offer the two answers on a game they no longer referee. */
describe("a game a club's exit took the booking off", () => {
  it("carries „Nicht mehr eingeteilt“ and no answers, whatever its booking last read", async () => {
    const { open, listed } = await drawnOf(
      spiel({ id: "5f0000000000000000000001", officiates: false, state: "agreed" }),
      spiel({ id: "5f0000000000000000000002", officiates: false, state: "expired" }),
    );

    const unbooked = { tone: "neutral", label: SERVER_COPY.area.schiedsrichter.unbooked };
    expect([open, listed.map(({ chip }) => chip)]).toStrictEqual([[], [unbooked, unbooked]]);
  });
});

/* A game owing its report is the referee's open work, which a row under its old booking's chip, a decline's or a
   call-off's since undone, would not name. */
describe("a game owing its report", () => {
  it("carries „Spielbericht fehlt“ whatever its booking last read", async () => {
    const owed = { past: true, bericht_owed: true };
    const { listed } = await drawnOf(
      spiel({ id: "5f0000000000000000000001", state: "declined", ...owed }),
      // An abandoned game used the ground and the referee, so its report is owed though it carries an event.
      spiel({ id: "5f0000000000000000000002", state: "cancelled", sonderereignis: "abgebrochen", ...owed }),
    );

    const missing = { tone: "warn", label: SERVER_COPY.overview.missing(COPY.spielplan.spielbericht) };
    expect(listed.map(({ chip }) => chip)).toStrictEqual([missing, missing]);
  });

  // The harm: the card says „Nichts offen“ while a report is owed, which only the game's row further down shows.
  it("stands in the „Termine“ card too, leading to the report, beside the bookings to answer", async () => {
    const { open } = await drawnOf(
      spiel({ id: "5f0000000000000000000001", state: "agreed", past: true, reportable: true, bericht_owed: true }),
      // Sent, so owed no more.
      spiel({ id: "5f0000000000000000000002", state: "agreed", past: true, reportable: true, submitted_at: "2026-11-17T19:00:00Z" }),
      spiel({ id: "5f0000000000000000000003", spielbestaetigung_id: "5f0000000000000000000b03" }),
    );

    expect(open.map(({ href, chip, acts }) => [href, chip, acts?.props.id])).toStrictEqual([
      [
        ROUTES.schiedsrichterSpielbericht.path("2027", "5f0000000000000000000001"),
        { tone: "warn", label: SERVER_COPY.overview.missing(COPY.spielplan.spielbericht) },
        undefined,
      ],
      [ROUTES.spiel.path("2027", "5f0000000000000000000003"), undefined, "5f0000000000000000000b03"],
    ]);
  });
});

/* A no-show's report stays open to write though nobody owes it, and a finished season's stored report is the referee's
   one way to read what they sent; any other row led to the report would open a page saying only what its chip says. */
describe("a game's row", () => {
  it("opens the match report where the referee writes it now or reads a stored one, and its match's pop-up else", async () => {
    const sent = { submitted_at: "2027-05-20T19:00:00Z" };
    const { listed } = await drawnOf(
      spiel({ id: "5f0000000000000000000001", spiel_nr: 1, past: true, reportable: true, bericht_owed: true }),
      spiel({ id: "5f0000000000000000000002", spiel_nr: 2, past: true, reportable: true, sonderereignis: "nichtantreten_team1" }),
      // A finished season's: its read serves no game as reportable.
      spiel({ id: "5f0000000000000000000003", spiel_nr: 3, past: true, ...sent }),
      spiel({ id: "5f0000000000000000000004", spiel_nr: 4 }),
      spiel({ id: "5f0000000000000000000005", spiel_nr: 5, past: true, sonderereignis: "ausgefallen" }),
      // The report's page refuses a game a club's exit took the referee off, a stored report included.
      spiel({ id: "5f0000000000000000000006", spiel_nr: 6, past: true, officiates: false, ...sent }),
    );

    const spielbericht = (id: string) => ROUTES.schiedsrichterSpielbericht.path("2027", id);
    const popUp = (id: string) => ROUTES.spiel.path("2027", id);
    expect(listed.map(({ href }) => href)).toStrictEqual([
      spielbericht("5f0000000000000000000001"),
      spielbericht("5f0000000000000000000002"),
      spielbericht("5f0000000000000000000003"),
      popUp("5f0000000000000000000004"),
      popUp("5f0000000000000000000005"),
      popUp("5f0000000000000000000006"),
    ]);
  });
});
