// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterAll, describe, expect, it, vi } from "vitest";

import { KONTAKT_LINK } from "@/core/brand";
import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { formatEuro } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { UNCONFIRMED_CHIP } from "@/kit/stateChips";
import { serveBackend } from "@/test-support/backend";
import { renderUnderNext } from "@/test-support/nextContexts";
import { signedInRequest } from "@/test-support/session";
import { seat } from "@/test-support/subjectFixtures";
import { thrownRedirect } from "@/test-support/thrownRedirect";

import type {
  FLAccountSeatEinwilligung,
  FLAufstellungPhase,
  FLTeamOverviewResponse,
  FLTeamPanelAufstellung,
  FLTeamPanelRegistrierung,
  FLTeamPanelSpielbestaetigung,
} from "@/core/generated/client/types";
import type { CardActRowProps } from "@/kit/Card";
import type { ProseText } from "@/kit/Link";
import type { ReactElement } from "react";

const TEAM = "6af32ed4205642a3fd5ee7e1";

const stored = { read: undefined as FLTeamOverviewResponse | undefined };

// The person's seats as Konto serves them, each club season's WhatsApp choice alone.
const account = {
  seats: [] as ReadonlyArray<
    Pick<FLAccountSeatEinwilligung, "team_id" | "saison_id"> & { einwilligung: Pick<FLAccountSeatEinwilligung["einwilligung"], "whatsapp"> }
  >,
};

// The league's calendar day the deadlines and the decline's proposal are judged by, set before the session is made so
// its stamps share the clock.
vi.setSystemTime(new Date("2026-11-10T12:00:00+01:00"));

const ANSWERED = /^\/spielbestaetigungen\/[0-9a-f]{24}\/answer\/team$/u;
const backend = serveBackend(({ method, path }) => {
  if (method === "GET" && path === "/saisons/frame")
    return {
      active_saison_id: "2027",
      saisons: [
        { id: "2027", status: "active" },
        { id: "2026", status: "past" },
      ],
    };
  if (method === "GET" && path === `/teams/${TEAM}/saisons/2027/overview`) return stored.read;
  if (method === "GET" && path === "/account/einwilligungen")
    return { ...account, bewerbungen: [], registrierungen: [], schiedsrichter: [], spieler: null };
  return method === "POST" && ANSWERED.test(path) ? new Response(null, { status: 204 }) : undefined;
});
signedInRequest({ email: "pia@example.org", records: { seats: [seat({ team_id: TEAM, saison_id: "2027", saison_status: "active" })] } });
const { default: TeamOverviewPage } = await import("./page");

afterAll(() => {
  vi.useRealTimers();
});

const spielbestaetigung = (overrides: Partial<FLTeamPanelSpielbestaetigung>): FLTeamPanelSpielbestaetigung => ({
  spielbestaetigung_id: "000000000000000000000001",
  spiel_id: "0000000000000000000000a1",
  ansetzung: { date: "2026-11-14", time: "16:00:00", spielort: null, team1_name: "Ahorn", team2_name: "Eiche" },
  side: "team1",
  state: "valid",
  deadline: "2026-11-12",
  spieltag_start: "2026-11-09",
  saison_end: "2026-11-29",
  vorschlag: null,
  kostenanteil: { mietpreis: 40, payment: 25 },
  ...overrides,
});

type Rows = ReadonlyArray<CardActRowProps & { id: string }>;

async function pageOf(held: Partial<Pick<FLTeamOverviewResponse, "spielbestaetigungen" | "aufstellungen" | "registrierungen">>) {
  stored.read = {
    shorthand: "AHO",
    full_name: "Ahorn-Gymnasium",
    logo_id: null,
    spielbestaetigungen: [],
    aufstellungen: [],
    registrierungen: [],
    registrierung_ends_on: null,
    seats: [],
    schiedsrichter: [],
    ...held,
  } satisfies FLTeamOverviewResponse;
  const page = (await TeamOverviewPage({ params: Promise.resolve({ team: TEAM, saison: "2027" }) } as Parameters<
    typeof TeamOverviewPage
  >[0])) as {
    props: { children: ReactElement<{ cards: ReadonlyArray<{ id: string; rows: Rows }>; seats: { foot: { text: ProseText } } }> };
  };
  return page.props.children.props;
}

async function rowsOf(card: string, held: Parameters<typeof pageOf>[0]): Promise<Rows> {
  const { cards } = await pageOf(held);
  return cards.find(({ id }) => id === card)?.rows ?? [];
}

// The harm: a contact pointed to a group they never joined, or past the group they are in, finds nobody there on the
// day; a choice given on another club or season is not theirs here.
describe("the pointer for trouble at a match", () => {
  const OTHER_TEAM = "6af32ed4205642a3fd5ee7e2";
  const pointerOf = async (seats: typeof account.seats) => {
    account.seats = seats;
    return (await pageOf({})).seats.foot.text;
  };

  it("names the WhatsApp group to a contact who allowed it on this club's season, else the league's mailbox", async () => {
    const allowed = await pointerOf([{ team_id: TEAM, saison_id: "2027", einwilligung: { whatsapp: true } }]);
    const elsewhere = await pointerOf([
      { team_id: TEAM, saison_id: "2027", einwilligung: { whatsapp: false } },
      { team_id: OTHER_TEAM, saison_id: "2027", einwilligung: { whatsapp: true } },
      { team_id: TEAM, saison_id: "2026", einwilligung: { whatsapp: true } },
    ]);

    expect([allowed, elsewhere]).toStrictEqual([[AREA_COPY.spielTrouble.inSeatGroup], AREA_COPY.spielTrouble.byMail(KONTAKT_LINK)]);
  });
});

// The harm: anyone signed in, typing any club's id, read that club's season as closed, where a team page turns away a
// person holding no seat on the club.
describe("a past season's address", () => {
  const pastAt = (team: string) =>
    TeamOverviewPage({ params: Promise.resolve({ team, saison: "2026" }) } as Parameters<typeof TeamOverviewPage>[0]);

  it("says the season is closed to a person holding the club, and turns away one who does not", async () => {
    const held = (await pastAt(TEAM)) as { props: { card: { title: string } } };
    const refused = await thrownRedirect(pastAt("6af32ed4205642a3fd5ee7e2"));

    expect([held.props.card.title, refused.address]).toStrictEqual([SERVER_COPY.area.pastSaison("2026"), ROUTES.area.path()]);
  });
});

const spielbestaetigungen = (...rows: readonly FLTeamPanelSpielbestaetigung[]) =>
  rowsOf("spielbestaetigungen", { spielbestaetigungen: [...rows] });

// Every id on the page is a 24-digit hex string, the fixture's beside its confirmation row's: an answer posted with
// the fixture's id, or with another row's, is refused or lands on another date, and no type tells them apart.
describe("a date's answer", () => {
  const first = spielbestaetigung({});
  const second = spielbestaetigung({
    spielbestaetigung_id: "000000000000000000000002",
    spiel_id: "0000000000000000000000a2",
    ansetzung: { date: "2026-11-21", time: "16:00:00", spielort: null, team1_name: "Ahorn", team2_name: "Linde" },
  });

  const answers = () =>
    backend.sent.filter(({ method }) => method === "POST").map(({ path, body }) => ({ path, answer: (body as { answer: string }).answer }));
  const answerPath = `/spielbestaetigungen/${second.spielbestaetigung_id}/answer/team`;

  it("agrees to the row pressed, by its confirmation row", async () => {
    const rows = await spielbestaetigungen(first, second);
    renderUnderNext(rows[1]?.acts as ReactElement);

    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.agree }));

    await waitFor(() => expect(answers()).toStrictEqual([{ path: answerPath, answer: "agreed" }]));
  });

  it("declines the row pressed, by its confirmation row", async () => {
    const rows = await spielbestaetigungen(first, second);
    renderUnderNext(rows[1]?.acts as ReactElement);

    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.decline }));
    const dialog = await screen.findByRole("dialog");
    // Day, month and year, then hour and minute: each field's segments in turn, the year's taking any digits after it.
    const [day, , , hour] = within(dialog).getAllByRole("spinbutton");
    await userEvent.click(day as HTMLElement);
    await userEvent.keyboard("25112026");
    await userEvent.click(hour as HTMLElement);
    await userEvent.keyboard("1800");
    await userEvent.click(within(dialog).getByRole("button", { name: COPY.shared.verb.decline }));

    await waitFor(() => expect(answers()).toStrictEqual([{ path: answerPath, answer: "declined" }]));
  });
});

// The harm: an acceptance binds the club to its costs, and the mail stating them is deleted or never opened, so the person
// pressing has read no sum anywhere.
describe("the costs of an open date", () => {
  it("stand on its row, the fixed sum included, and as a least sum while no referee is booked", async () => {
    const rows = await spielbestaetigungen(
      spielbestaetigung({ kostenanteil: { mietpreis: 40, payment: 25 } }),
      spielbestaetigung({ kostenanteil: { mietpreis: 40, payment: null } }),
    );

    expect(rows.map((row) => row.line)).toStrictEqual([
      expect.stringContaining(`Kosten ${formatEuro(90)}`),
      expect.stringContaining(`Kosten mindestens ${formatEuro(65)}`),
    ]);
  });
});

// The backend refuses the rest, so a button for it would end on a refusal the person cannot repair.
describe("a date past the team's own word", () => {
  it("still takes the agreement past its deadline, and nothing once declined", async () => {
    const [expired, declined] = await spielbestaetigungen(spielbestaetigung({ state: "expired" }), spielbestaetigung({ state: "declined" }));
    renderUnderNext(expired?.acts as ReactElement);

    expect(screen.getAllByRole("button").map(({ textContent }) => textContent)).toStrictEqual([COPY.shared.verb.agree]);
    expect(declined?.acts).toBeUndefined();
  });
});

// The harm: a chip on every waiting row is noise the one row in trouble drowns in, so a chip flags trouble alone.
describe("a registration's row", () => {
  it("carries „Unbestätigt“ while the team may not admit the pupil yet, and no chip once it may", async () => {
    const registrierung = (registrierung_id: string, admissible: boolean): FLTeamPanelRegistrierung => ({
      registrierung_id,
      first_name: "Mia",
      last_name: "Muster",
      position: null,
      stufe: null,
      admissible,
    });
    const rows = await rowsOf("registrierungen", {
      registrierungen: [registrierung("000000000000000000000001", false), registrierung("000000000000000000000002", true)],
    });

    expect(rows.map(({ chip }) => chip)).toStrictEqual([UNCONFIRMED_CHIP, undefined]);
  });
});

// A row past its due mark that says so only in its muted line reads as one still in time.
describe("a line-up's row", () => {
  it("carries „Überfällig“ from its due mark and „Gesperrt“ from the lock", async () => {
    const aufstellung = (phase: FLAufstellungPhase): FLTeamPanelAufstellung => ({
      spiel_id: "0000000000000000000000a1",
      ansetzung: { date: "2026-11-14", time: "16:00:00", spielort: null, team1_name: "Ahorn", team2_name: "Eiche" },
      marks: { due_at: "2026-11-13T15:00:00Z", locks_at: "2026-11-14T14:00:00Z", phase, stored: false },
    });
    const rows = await rowsOf("aufstellungen", { aufstellungen: [aufstellung("open"), aufstellung("overdue"), aufstellung("locked")] });

    const overdue = { tone: "danger", label: COPY.aufstellung.overdue };
    expect(rows.map(({ chip }) => chip)).toStrictEqual([undefined, overdue, { tone: "neutral", label: COPY.aufstellung.locked }]);
  });
});
