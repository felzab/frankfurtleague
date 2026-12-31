// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { assert, describe, expect, it, vi } from "vitest";

import { ADMIN_EMAIL } from "@/test-support/authDoubles";
import { serveBackend } from "@/test-support/backend";
import { browserClientDouble } from "@/test-support/browserClientDouble";
import { renderUnderNext } from "@/test-support/nextContexts";
import { posted } from "@/test-support/posted";
import { signedInRequest } from "@/test-support/session";
import { thrownRedirect } from "@/test-support/thrownRedirect";

import type { TeamValues } from "@/app/admin/(editor)/saisons/[saison]/teams/[team]/teamValues";
import type { ReactElement } from "react";

/* A form posts each box under its `name`, which `tsc` reads against nothing and a lane's unit test passes as an object,
   so a name meeting no key loses its value at the parse with every check green. */
const backend = serveBackend();
const { arriveAs, store } = signedInRequest();

// The passkey every touch asks answers signed in, as the platform's WebAuthn would.
vi.mock("@/core/auth/browserClient", () => browserClientDouble(async () => ({ data: { status: true }, error: null })));

/** One request the backend takes for a form, by its method and its endpoint, and its answer; any other request fails the case. */
type Takes = readonly [method: string, endpoint: string, answer: unknown];

/** The backend taking the requests a form's write sends, each by its method and endpoint alone. */
function takes(...requests: readonly Takes[]): void {
  backend.answerWith(({ method, path: endpoint }) => requests.find(([taken, at]) => taken === method && at === endpoint)?.[2]);
}

const requestsSent = () => backend.sent.map(({ method, path: endpoint, body }) => [`${method} ${endpoint}`, body]);

/**
 * Every box under `root` by its name, what the form carries unseen left out: an unpicked radio group posts nothing though
 * its name stands.
 */
const namesWithin = (root: Element): string[] => [
  ...new Set([...root.querySelectorAll("[name]")].flatMap((box) => (box.closest("[hidden]") === null ? (box.getAttribute("name") ?? []) : []))),
];

/** Every box of a form's fields, mounted on their own. */
const namesIn = (element: ReactElement): string[] => {
  const { container, unmount } = render(<form>{element}</form>);
  const names = namesWithin(container);
  unmount();
  return names;
};

/** The dialog `element` opens on the press of its button named `trigger`, or of its one button. */
async function openedDialog(element: ReactElement, trigger?: string): Promise<HTMLElement> {
  renderUnderNext(element);
  await userEvent.click(trigger === undefined ? screen.getByRole("button") : screen.getByRole("button", { name: trigger }));
  return screen.findByRole("dialog");
}

/** The dialog's own press, on its one submit button, as a person sends it. */
async function send(dialog: HTMLElement): Promise<void> {
  await userEvent.click(within(dialog).getByRole("button", { name: (_, button) => button.getAttribute("type") === "submit" }));
}

/**
 * What a person typed, by the name of each box it stands in, posted under every name the form posts: a value whose
 * name the form posts nowhere is not sent, as a browser sends it under no name.
 */
function formOf(names: Iterable<string>, typed: Readonly<Record<string, string>>): FormData {
  const named = new Set(names);
  return posted(Object.fromEntries(Object.entries(typed).filter(([name]) => named.has(name))));
}

/** Fails where the form renders a box the case types nothing into: a box no case fills is a box no case holds. */
function everyBoxTyped(names: readonly string[], typed: Readonly<Record<string, string>>): void {
  const untyped = names.filter((name) => !Object.hasOwn(typed, name));
  assert(untyped.length === 0, `the case types nothing into ${untyped.join(", ")}: give each a value`);
}

/** What a confirmation page carries beside its boxes: the one-shot form's act and token, and the page's label. */
const CARRIED = ["act", "token", "text_version"] as const;

/** The carried values of a confirmation's main act, under the label `version` names. */
const carriedBy = (version: string) => ({
  act: "primary",
  token: "link-token",
  text_version: version,
});

const PERSON = ["website_name", "website_media", "instagram_name", "instagram_media", "whatsapp"] as const;
const SEAT = ["whatsapp", "website_media", "instagram_media"] as const;

/** Every one of the boxes ticked, as a browser posts them. */
const every = (boxes: readonly string[]) => Object.fromEntries(boxes.map((name) => [name, "on"]));

const ID = "64b000000000000000000002";
const TEAM = "64a000000000000000000001";

/** The club the team editor opens on. */
const TEAM_VALUES: TeamValues = {
  name: "Goethe",
  shorthand: "GOE",
  full_name: "Goethe-Gymnasium Frankfurt",
  schulform: "",
  website_url: "",
  description: "",
  street: "Friedrich-Ebert-Anlage",
  house_number: "22",
  postcode: "60325",
  district: "",
  city: "Frankfurt am Main",
  gruppe: "B",
  trikot_farbe: "",
};

describe("each form's posted names meet its lane's keys", () => {
  it("loses no box of the referee create dialog", async () => {
    const { createSchiedsrichter } = await import("@/app/admin/(list)/schiedsrichter/createSchiedsrichter");
    const { SchiedsrichterFields } = await import("@/app/admin/(list)/schiedsrichter/SchiedsrichterFields");
    const names = namesIn(<SchiedsrichterFields teams={[]} />);
    const typed = { email: "erika@example.org", team_id: TEAM, default_payment: "25" };
    everyBoxTyped(names, typed);
    takes(["POST", "/schiedsrichter", { confirmation: { email: "erika@example.org" } }]);

    // The touched dialog posts the page's holder beside its boxes, and its note names the mailbox in a catalogue's wording
    // this core test may not import.
    const touched = formOf([...names, "holder"], { ...typed, holder: ADMIN_EMAIL });
    expect(await createSchiedsrichter(touched)).toStrictEqual({
      ok: true,
      value: undefined,
      note: expect.stringContaining("erika@example.org") as unknown,
    });
    expect(requestsSent()).toStrictEqual([["POST /schiedsrichter", { email: "erika@example.org", team_id: TEAM, default_payment: 25 }]]);
  });

  it("loses no box of the venue create dialog", async () => {
    const { createSpielort } = await import("@/features/spielorte/createSpielort");
    const { SpielortFields } = await import("@/features/spielorte/SpielortFields");
    const names = namesIn(<SpielortFields />);
    const typed = {
      name: "Sporthalle Nord",
      street: "Hauptstraße",
      house_number: "12a",
      postcode: "60311",
      district: "Innenstadt",
      city: "Frankfurt am Main",
      default_mietpreis: "40",
      note: "Eingang im Hof",
    };
    everyBoxTyped(names, typed);
    takes(["POST", "/spielorte", { id: ID }]);

    expect(await createSpielort(formOf(names, typed))).toStrictEqual({ ok: true, value: ID });
    expect(requestsSent()).toStrictEqual([
      [
        "POST /spielorte",
        {
          name: "Sporthalle Nord",
          default_mietpreis: 40,
          note: "Eingang im Hof",
          address: { street: "Hauptstraße", house_number: "12a", postcode: "60311", district: "Innenstadt", city: "Frankfurt am Main" },
        },
      ],
    ]);
  });

  it("loses no box of the season create dialog", async () => {
    const { createSaison } = await import("@/app/admin/(list)/saisons/createSaison");
    const { CreateFields } = await import("@/app/admin/(list)/saisons/CreateFields");
    const names = namesIn(<CreateFields next={{ start: null, end: null }} />);
    const typed = { start_date: "2027-03-06", end_date: "2027-07-03" };
    everyBoxTyped(names, typed);
    takes(["POST", "/saisons", new Response(null, { status: 204 })]);

    expect(await createSaison(formOf(names, typed))).toStrictEqual({ ok: true, value: undefined });
    expect(requestsSent()).toStrictEqual([["POST /saisons", { start_date: "2027-03-06", end_date: "2027-07-03" }]]);
  });

  it("loses no box of the club create dialog", async () => {
    const { createTeam } = await import("@/app/admin/(list)/saisons/[saison]/teams/createTeam");
    const { TeamFields } = await import("@/app/admin/(list)/saisons/[saison]/teams/TeamFields");
    const names = namesIn(<TeamFields />);
    const address = { street: "Friedrich-Ebert-Anlage", house_number: "22", postcode: "60325", district: "Westend", city: "Frankfurt am Main" };
    const team = {
      name: "Goethe",
      shorthand: "GOE",
      full_name: "Goethe-Gymnasium Frankfurt",
      schulform: "gymnasium_g9",
      website_url: "https://goethe.example.org",
    };
    const typed = { ...team, ...address };
    everyBoxTyped(names, typed);
    takes(["POST", "/teams", new Response(null, { status: 204 })]);

    expect(await createTeam(formOf(names, typed))).toStrictEqual({ ok: true, value: undefined });
    expect(requestsSent()).toStrictEqual([["POST /teams", { ...team, description: "", address }]]);
  });

  // The referee's names and number reach the record through these boxes alone, and the licence box is declared, never sent.
  it("loses no box of a referee's confirmation", async () => {
    const { ConfirmationFields } = await import("@/app/(classic)/confirm/ConfirmationFields");
    const { answerSchiedsrichter } = await import("@/app/(classic)/confirm/schiedsrichter/answerSchiedsrichter");
    const { SCHIEDSRICHTER_TEXT_VERSION } = await import("@/core/einwilligungWordings");
    const { SERVER_COPY } = await import("@/core/serverCopy");
    const words = SERVER_COPY.schiedsrichterConfirmation;
    const names = namesIn(
      <ConfirmationFields
        textVersion={SCHIEDSRICHTER_TEXT_VERSION}
        minimumAge={16}
        earliestBirth={"1900-01-01"}
        latestBirth={"2030-01-01"}
        schiedsrichter={{ age: words.age(16), label: words.scheinHeld, line: words.scheinShow }}
      />,
    );
    const person = { first_name: "Erika", last_name: "Muster", phone: "069 90009123" };
    const typed = { ...person, birth_date: "1990-05-01", ...every(PERSON), schein_held: "on" };
    everyBoxTyped(names, typed);
    await arriveAs(null);
    takes(["POST", "/schiedsrichter/confirmation", new Response(null, { status: 204 })]);

    // Done, the press leads on to the done page, which Next's redirect thrown past the action names.
    await thrownRedirect(answerSchiedsrichter(formOf([...names, ...CARRIED], { ...typed, ...carriedBy(SCHIEDSRICHTER_TEXT_VERSION) })));

    expect(requestsSent()).toStrictEqual([
      [
        "POST /schiedsrichter/confirmation",
        {
          token: "link-token",
          ...person,
          birth_date: "1990-05-01",
          ...Object.fromEntries(PERSON.map((name) => [name, true])),
          text_version: SCHIEDSRICHTER_TEXT_VERSION,
        },
      ],
    ]);
  });

  // A consent box whose name meets no key parses as no consent.
  it("loses no box of a contact person's confirmation", async () => {
    const { ConfirmationFields } = await import("@/app/(classic)/confirm/ConfirmationFields");
    const { answerKontakt } = await import("@/app/(classic)/confirm/kontakt/answerKontakt");
    const { SEAT_TEXT_VERSION } = await import("@/core/einwilligungWordings");
    const names = namesIn(
      <ConfirmationFields
        textVersion={SEAT_TEXT_VERSION}
        minimumAge={16}
        earliestBirth={"1900-01-01"}
        latestBirth={"2030-01-01"}
      />,
    );
    const typed = { birth_date: "1985-09-12", ...every(SEAT) };
    everyBoxTyped(names, typed);
    await arriveAs(null);
    takes(["POST", "/bewerbungen/confirmation", new Response(null, { status: 204 })]);

    // Done, the press leads on to the done page, which Next's redirect thrown past the action names.
    await thrownRedirect(answerKontakt(formOf([...names, ...CARRIED], { ...typed, ...carriedBy(SEAT_TEXT_VERSION) })));

    expect(requestsSent()).toStrictEqual([
      [
        "POST /bewerbungen/confirmation",
        {
          answer: "given",
          token: "link-token",
          birth_date: "1985-09-12",
          ...Object.fromEntries(SEAT.map((name) => [name, true])),
          text_version: SEAT_TEXT_VERSION,
        },
      ],
    ]);
  });

  /* The harm: a confirmation pressed on a page drawn before a rewording's deploy recorded under the labels of words the
     person never saw, the record being the consent's only trace. */
  it("sends nothing for a confirmation posting a label no longer current, answering it as a stale page", async () => {
    const { answerKontakt } = await import("@/app/(classic)/confirm/kontakt/answerKontakt");
    const { COPY } = await import("@/core/copy/shared");
    const typed = { birth_date: "1985-09-12", ...every(SEAT) };
    await arriveAs(null);
    takes(["POST", "/bewerbungen/confirmation", new Response(null, { status: 204 })]);

    // The label a page drawn under an earlier wording carries.
    const replaced = carriedBy("2025-01-kontakt-0");
    const answer = await answerKontakt(formOf([...Object.keys(typed), ...CARRIED], { ...typed, ...replaced }));

    expect(answer).toStrictEqual({ ok: false, reason: COPY.shared.failure.stale });
    expect(requestsSent()).toStrictEqual([]);
  });

  // The application posts dotted names `bewerbungOf` reads by string, so an optional box meeting no key turns silently
  // null; a digit string survives both its text's and its figure's reading.
  it.each([
    ["a new school's", []],
    ["a listed school's", [{ id: "team", name: "Schule" }]],
  ])("carries every box of %s application into its body", async (_, schulen) => {
    const { bewerbungOf } = await import("@/app/(classic)/bewerbung/[saison]/bewerbungOf");
    const { BewerbungFields } = await import("@/app/(classic)/bewerbung/[saison]/BewerbungFields");
    const names = namesIn(
      <BewerbungFields
        schulen={schulen}
        taken={[]}
      />,
    );
    const valueOf = (name: string) => String(100_000 + names.indexOf(name));
    const body = JSON.stringify(bewerbungOf(Object.fromEntries(names.map((name) => [name, valueOf(name)]))));

    expect(names.filter((name) => !body.includes(valueOf(name)))).toStrictEqual([]);
  });

  /* A form drawn inside its dialog posts what the dialog renders once opened, beside what the page's code sets on the
     way: a box renamed in the component, or a key renamed in its lane, leaves its value out of the request. */
  describe("a form drawn in its dialog", () => {
    // The harm: an acceptance that succeeds without the note its school was to be mailed, which no page shows.
    it("sends the note typed into an acceptance's box and folded away", async () => {
      const { AcceptDialog } = await import("@/app/admin/(list)/saisons/[saison]/bewerbungen/[bewerbung]/DecisionDialogs");
      const { AcceptFields } = await import("@/features/bewerbungen/AcceptFields");
      const { COPY } = await import("@/core/copy/shared");
      takes(["POST", `/bewerbungen/${ID}/accept`, new Response(null, { status: 204 })]);

      const dialog = await openedDialog(
        <AcceptDialog
          id={ID}
          version={3}>
          <AcceptFields
            subject={{ wish: "blau", newSchool: false, shorthand: "GOE" }}
            gruppen={[{ gruppe: "A", free: 1 }]}
            taken={[]}
            picked={{ gruppe: "A", trikot_farbe: "blau", shorthand: "" }}
          />
        </AcceptDialog>,
      );
      const fold = within(dialog).getByRole("button", { name: COPY.shared.note });
      await userEvent.click(fold);
      await userEvent.type(within(dialog).getByRole("textbox", { name: COPY.shared.note }), "Willkommen");
      await userEvent.click(fold);
      expect(fold.getAttribute("aria-expanded")).toBe("false");
      await send(dialog);

      const body = { gruppe: "A", trikot_farbe: "blau", shorthand: null, note: "Willkommen", version: 3 };
      await waitFor(() => expect(requestsSent()).toStrictEqual([[`POST /bewerbungen/${ID}/accept`, body]]));
    });

    // The Zusage's two boxes are all it posts, sent by the dialog's own press.
    it("loses no box of a Zusage's dialog", async () => {
      const { ZusageDialog } = await import("@/features/spielbestaetigungen/ZusageDialog");
      const { enterZusage } = await import("@/features/spielbestaetigungen/enterZusage");
      takes(["POST", `/spielbestaetigungen/${ID}/enter`, { version: 2 }]);

      const dialog = await openedDialog(
        <ZusageDialog
          parties={[{ id: ID, label: { record: "Goethe" } }]}
          spiel={{ name: { record: "Goethe vs. Lessing" }, when: { record: "Sa., 14.11. · 16:00" } }}
          run={enterZusage}
          rules={{}}
        />,
      );
      await userEvent.type(within(dialog).getByRole("textbox"), "Telefonisch zugesagt");
      await send(dialog);

      await waitFor(() =>
        expect(requestsSent()).toStrictEqual([[`POST /spielbestaetigungen/${ID}/enter`, { reason: "Telefonisch zugesagt" }]]),
      );
    });

    // The harm: a day set from the Übersicht that saves the match without it, answered as done.
    it("loses no box of „Termin setzen“", async () => {
      const { AppointmentDialog } = await import("@/app/admin/(list)/saisons/[saison]/AppointmentDialog");
      const { dayOf, timeOf } = await import("@/core/format");
      const { SPIEL } = await import("@/test-support/spielFixtures");
      takes(
        ["GET", `/spiele/${SPIEL.id}`, { spiel: { ...SPIEL, version: 3 }, elfmeterschiessen_in_gruppenphase: false }],
        ["PATCH", `/spiele/${SPIEL.id}`, { advanced_to: [], released_sides: [], spieltag_ends: null, version: 4 }],
      );

      const dialog = await openedDialog(
        <AppointmentDialog
          spiel={SPIEL.id}
          version={3}
          date={dayOf("2027-03-14")}
          time={timeOf("15:30:00")}
        />,
      );
      await send(dialog);

      await waitFor(() =>
        expect(requestsSent()).toContainEqual([
          `PATCH /spiele/${SPIEL.id}`,
          expect.objectContaining({ date: "2027-03-14", time: "15:30:00", version: 3 }),
        ]),
      );
    });

    // The rename sets the row and the holder on its form in the page's code, so the dialog's own press is what posts
    // them; it writes the sign-in store alone, so the row it names is what the case reads.
    it("loses no key of a passkey's rename", async () => {
      const { SecurityBoxes } = await import("@/app/account/(pages)/security/SecurityBoxes");
      const { COPY } = await import("@/core/copy/shared");
      const { ACCOUNT_COPY } = await import("@/core/copy/account");
      const account = store.user.find(({ email }) => email === ADMIN_EMAIL);
      assert(account !== undefined, "the administrator's arrival wrote no account");
      store.passkey.push({
        id: "pk-1",
        name: "Laptop",
        userId: account.id,
        credentialID: "credential-of-the-laptop",
        publicKey: "fabricated-public-key",
        counter: 0,
        deviceType: "singleDevice",
        backedUp: false,
        transports: "internal",
        createdAt: new Date(),
      });

      const dialog = await openedDialog(
        <SecurityBoxes
          holder={ADMIN_EMAIL}
          passkeys={{
            rows: [{ id: "pk-1", name: "Laptop", dates: ACCOUNT_COPY.passkeys.dates(new Date()), thisDevice: true }],
            lastKept: undefined,
          }}
          devices={1}
          renameRules={{}}
        />,
        COPY.shared.verb.rename,
      );
      await userEvent.clear(within(dialog).getByRole("textbox"));
      await userEvent.type(within(dialog).getByRole("textbox"), "Telefon");
      await send(dialog);

      await waitFor(() =>
        expect(store.passkey.filter(({ id }) => id === "pk-1").map(({ userId, name }) => [userId, name])).toStrictEqual([
          [account.id, "Telefon"],
        ]),
      );
    });

    /* No journey writes a club's Trainer, whose optional „Übernimmt zugleich“, renamed, would answer saved and keep the
       stored claim; the dialog's own press posts the page's carry beside the boxes. */
    it("loses no box of „Sitz bearbeiten“", async () => {
      const { TeamEditor } = await import("@/app/admin/(editor)/saisons/[saison]/teams/[team]/TeamEditor");
      const { COPY } = await import("@/core/copy/shared");
      const { dayOf } = await import("@/core/format");
      const person = { first_name: "Jana", last_name: "Schmidt", email: "jana@example.org", phone: "069 90009765" };
      const dialog = await openedDialog(
        <TeamEditor
          team={TEAM}
          saison="2027"
          title={{ record: "Goethe" }}
          record={{ id: TEAM, version: 3, values: TEAM_VALUES }}
          rules={{}}
          seatRules={{}}
          holder={ADMIN_EMAIL}
          logo={<></>}
          austrittRules={{}}
          retirement={{ kind: "retire" }}
          row={{
            saisonTitle: COPY.shared.saisonName("2027"),
            gruppen: [],
            gruppeLocked: null,
            colours: [],
            colourLocked: null,
            austritt: null,
            version: 3,
            seats: [
              {
                id: "trainer",
                name: { record: "Jana Schmidt" },
                chips: [],
                line: { record: "" },
                target: { seat: "trainer", seats: ["trainer"], asks: false, person, trainerAlso: "ansprechperson" },
              },
            ],
            invitation: { facts: [], live: null },
            waiting: [],
            austrittSetup: { stands: null, today: dayOf("2026-03-01") },
          }}
        />,
        COPY.shared.withObject(COPY.team.seat, "edit"),
      );
      // The boxes the dialog opens on, each holding the seat's stored value.
      const drawn = { ...person, trainer_is_also: "ansprechperson" };
      everyBoxTyped(namesWithin(dialog), drawn);
      takes(["PUT", `/teams/${TEAM}/saisons/2027/kontakte/trainer`, { email: null }]);
      await send(dialog);

      // The dry run before the touch, then the write.
      const seat = [`PUT /teams/${TEAM}/saisons/2027/kontakte/trainer`, { ...drawn, version: 3 }];
      await waitFor(() => expect(requestsSent()).toStrictEqual([seat, seat]));
    });

    /* No journey writes an application's seat, and its server page exports nothing a case can draw, so the case holds the
       seat dialog's boxes alone, beside a carry of its own. */
    it("loses no box of an application's „Sitz bearbeiten“", async () => {
      const { writeBewerbungSeat } = await import("@/app/admin/(list)/saisons/[saison]/bewerbungen/[bewerbung]/seatActs");
      const { SeatActs } = await import("@/features/teams/SeatActs");
      const { COPY } = await import("@/core/copy/shared");
      const person = { first_name: "Jana", last_name: "Schmidt", email: "jana@example.org", phone: "069 90009765" };
      const carried = { id: ID, seat: "trainer", version: "3", holder: ADMIN_EMAIL };
      const dialog = await openedDialog(
        <SeatActs
          seats={["trainer"]}
          person={person}
          rules={{}}
          write={writeBewerbungSeat}
          carry={{ id: carried.id, seat: carried.seat, version: carried.version }}
          holder={ADMIN_EMAIL}
          link={null}
          mail="bewerbung_confirmation"
        />,
        COPY.shared.withObject(COPY.team.seat, "edit"),
      );
      const names = namesWithin(dialog);
      everyBoxTyped(names, person);
      takes(["POST", `/bewerbungen/${ID}/kontakte/trainer`, { email: "jana@example.org" }]);

      expect(await writeBewerbungSeat(formOf([...names, ...Object.keys(carried)], { ...person, ...carried }))).toMatchObject({ ok: true });
      expect(requestsSent()).toStrictEqual([[`POST /bewerbungen/${ID}/kontakte/trainer`, { ...person, version: 3 }]]);
    });
  });
});
