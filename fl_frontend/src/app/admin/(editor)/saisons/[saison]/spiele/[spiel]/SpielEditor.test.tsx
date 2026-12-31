// @vitest-environment jsdom
import { getDefaultNormalizer, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { saveSpiel } from "@/features/spiele/saveSpiel";
import { serveBackend } from "@/test-support/backend";
import { renderUnderNext } from "@/test-support/nextContexts";
import { signedInRequest } from "@/test-support/session";

import type { Copy } from "@/core/copy";
import type { SpielValues } from "@/features/spiele/spielValues";
import type { NextContexts } from "@/test-support/nextContexts";
import type { Adoption } from "./SpielEditor";

const backend = serveBackend();
// An administrator's session, which the venue's create runs behind.
signedInRequest();

// The editor's server actions, as the client calls them.
vi.mock("@/features/spiele/saveSpiel", () => ({ saveSpiel: vi.fn() }));
vi.mock("@/features/reports/removalActs", () => ({ removePicture: vi.fn() }));
vi.mock("./photoActs", () => ({ uploadPhoto: vi.fn() }));

const { SpielEditor } = await import("./SpielEditor");

const save = vi.mocked(saveSpiel);

beforeEach(() => {
  save.mockReset();
  save.mockResolvedValue({ ok: true, value: 4 });
});

const WORDS = ADMIN_COPY.spiel;
const SPIEL_ID = "64b000000000000000000001";

const AT_ADDRESS: NextContexts = { pathname: `/admin/saisons/2027/spiele/${SPIEL_ID}`, params: { saison: "2027", spiel: SPIEL_ID } };

/** A played group match whose stored 1:0 the administrator typed in by hand. */
const STORED: SpielValues = {
  team1: "64b000000000000000000003",
  team2: "64b000000000000000000004",
  date: null,
  time: null,
  spielort: null,
  mietpreis: "",
  schiedsrichter: null,
  payment: "",
  hasErgebnis: true,
  tore1: "1",
  tore2: "0",
  elfmeterschiessen1: "",
  elfmeterschiessen2: "",
  sonderereignis: "",
};

/** The referee's report at its second version, proposing the same 1:0. */
const ADOPTION: Adoption = {
  version: 2,
  text: WORDS.fromSpielbericht(COPY.spielplan.score({ team1: 1, team2: 0 }, null)),
  values: { sonderereignis: "", hasErgebnis: true, tore1: "1", tore2: "0", elfmeterschiessen1: "", elfmeterschiessen2: "" },
  differing: false,
  adoptable: true,
};

type EditorProps = Parameters<typeof SpielEditor>[0];

function Editor({
  values = STORED,
  adoption = ADOPTION,
  adoptedErgebnis,
  phase = "gruppenphase",
  teams = null,
  setAside = null,
  spielorte = [],
  schiedsrichter = [],
  bookedRefusal,
  withoutEinwilligung = [],
  closed,
}: {
  values?: SpielValues;
  adoption?: Adoption | null;
  adoptedErgebnis?: Adoption["values"];
  phase?: EditorProps["phase"];
  teams?: EditorProps["teams"];
  setAside?: Copy | null;
  spielorte?: EditorProps["spielorte"];
  schiedsrichter?: EditorProps["schiedsrichter"];
  bookedRefusal?: Copy;
  withoutEinwilligung?: EditorProps["withoutEinwilligung"];
  closed?: EditorProps["closed"];
}) {
  return (
    <SpielEditor
      title={{ record: "Ahorn vs. Eiche" }}
      preview={ADOPTION.text}
      record={{ id: SPIEL_ID, version: 3, values }}
      spielNr={7}
      phase={phase}
      elfmeterschiessenInGruppenphase={false}
      begun
      sides={{
        team1: { name: { record: "Ahorn" }, plaque: { record: "AHO" } },
        team2: values.team2 === null ? null : { name: { record: "Eiche" }, plaque: { record: "EIC" } },
      }}
      quellen={{ team1: null, team2: null }}
      teams={teams}
      spielorte={spielorte}
      schiedsrichter={schiedsrichter}
      {...(bookedRefusal === undefined ? {} : { bookedRefusal })}
      rules={{}}
      spielbericht={{
        head: { nameLabel: COPY.shared.spieler, stack: true, columns: [] },
        rows: [],
        plural: COPY.shared.tore,
        remarks: null,
        sidesChanged: null,
        setAside,
      }}
      adoption={adoption}
      {...(adoptedErgebnis === undefined ? {} : { adoptedErgebnis })}
      showsBericht={ADOPTION.version}
      answers={[]}
      aufstellungen={[]}
      photos={[]}
      withoutEinwilligung={withoutEinwilligung}
      spielortRules={{}}
      {...(closed === undefined ? {} : { closed })}
    />
  );
}

// The harm: a report agreeing with a result typed in by hand reads as differing for good and its cards never reach the
// public page, nothing on the editor letting the administrator adopt it.
describe("a report whose proposal the fields already hold", () => {
  it("is offered for adoption, the press counting as one change whose save stamps the report", async () => {
    renderUnderNext(<Editor />, AT_ADDRESS);

    // Turning down a proposal the result already holds would adopt it.
    expect(screen.queryByRole("button", { name: COPY.shared.verb.discard })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.adopt }));

    // The count keeps its no-break space, which the default normaliser would collapse.
    expect(screen.getByText(COPY.template.changesPending(1), { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.save }));
    // No field of the match changed: the press is the whole save.
    await waitFor(() => expect(save).toHaveBeenCalledWith({ id: SPIEL_ID, version: 3, changes: {}, adoptsBericht: 2, showsBericht: 2 }));
  });
});

// The harm: a result entered before the report arrived, the report proposing another, which no save could close, since
// a save changing no field sends nothing: the Übersicht would list it for good.
describe("a report whose proposal the stored result is not", () => {
  it("is turned down by „Verwerfen“, the press counting as one change whose save sends the report's version alone", async () => {
    renderUnderNext(
      <Editor
        values={{ ...STORED, tore1: "2" }}
        adoption={{ ...ADOPTION, differing: true }}
      />,
      AT_ADDRESS,
    );

    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.discard }));

    expect(screen.getByText(COPY.template.changesPending(1), { normalizer: getDefaultNormalizer({ collapseWhitespace: false }) })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.save }));
    // Nothing adopted: the save sets the report aside against the result it leaves.
    await waitFor(() => expect(save).toHaveBeenCalledWith({ id: SPIEL_ID, version: 3, changes: {}, adoptsBericht: null, showsBericht: 2 }));
  });

  // The harm: a proposal the save would refuse adopted only by typing a shoot-out that never took place.
  it("is offered for „Verwerfen“ alone where the save would refuse its result", async () => {
    renderUnderNext(
      <Editor
        values={{ ...STORED, tore1: "2" }}
        adoption={{ ...ADOPTION, differing: true, adoptable: false }}
      />,
      AT_ADDRESS,
    );

    expect(screen.queryByRole("button", { name: COPY.shared.verb.adopt })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.discard }));
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.save }));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ id: SPIEL_ID, version: 3, changes: {}, adoptsBericht: null, showsBericht: 2 }));
  });
});

// The harm: nothing saying what the referee reported while the league decides, so the report's goals are typed as the
// result; or the report drawn muted, as if already set aside, or offered for a press its save refuses.
describe("a report whose proposal the save would refuse, no result standing", () => {
  it("says what it proposed at full weight, with no act on it", () => {
    const text = WORDS.fromSpielbericht(
      COPY.shared.line([COPY.spielplan.score({ team1: 1, team2: 1 }, null), COPY.spielplan.sonderereignis.abgebrochen]),
    );
    renderUnderNext(
      <Editor
        values={{ ...STORED, hasErgebnis: false, tore1: "", tore2: "" }}
        adoption={{ ...ADOPTION, text, differing: false, adoptable: false }}
      />,
      AT_ADDRESS,
    );

    expect(screen.getByText(text).classList.contains("text-fg-muted")).toBe(false);
    expect([COPY.shared.verb.adopt, COPY.shared.verb.discard].map((name) => screen.queryByRole("button", { name }))).toStrictEqual([
      null,
      null,
    ]);
  });
});

// The harm: a result saved unlike the referee's report stands over the report's goals as if they agreed, nothing saying
// the save set the report aside; or the report is offered for „Übernehmen“ again against the result decided.
describe("a report a save set aside", () => {
  it("says what it proposed and that it was set aside, with no act on it", () => {
    const line = COPY.shared.line([ADOPTION.text, COPY.shared.toast.done.discard]);
    renderUnderNext(
      <Editor
        adoption={null}
        setAside={line}
      />,
      AT_ADDRESS,
    );

    expect(screen.getByText(line)).toBeTruthy();
    expect(screen.queryByRole("button", { name: COPY.shared.verb.adopt })).toBeNull();
  });
});

// The harm: one goal corrected, and the save takes every goal and card of the match off the public page unannounced.
describe("a score typed unlike the report's", () => {
  it.each([
    { state: "proposed", report: { adoption: ADOPTION } },
    { state: "adopted", report: { adoption: null, adoptedErgebnis: ADOPTION.values } },
  ])("says the save drops a report standing as $state, until the report's own score is back", async ({ report }) => {
    renderUnderNext(<Editor {...report} />, AT_ADDRESS);
    const dropped = () => screen.queryByText(new RegExp(WORDS.spielberichtDropped));
    const type = async (tore: string) => {
      const [box] = screen.getAllByRole("textbox", { name: new RegExp(COPY.shared.tore) });
      if (box === undefined) throw new Error("the score shows no box for the goals");
      await userEvent.clear(box);
      await userEvent.type(box, tore);
    };
    expect(dropped()).toBeNull();

    await type("2");
    expect(dropped()).not.toBeNull();
    expect(dropped()?.textContent, "the winner, the one check against swapped figures, gave way to it").not.toBe(WORDS.spielberichtDropped);

    await type("1");
    expect(dropped()).toBeNull();
  });

  it("says so on a level knockout match too, whose shoot-out a save may leave empty", async () => {
    renderUnderNext(
      <Editor
        phase="finale"
        adoption={null}
        adoptedErgebnis={ADOPTION.values}
      />,
      AT_ADDRESS,
    );
    const [, box] = screen.getAllByRole("textbox", { name: new RegExp(COPY.shared.tore) });
    if (box === undefined) throw new Error("the score shows no box for the second club's goals");
    await userEvent.clear(box);
    await userEvent.type(box, "1");

    expect(screen.queryByText(WORDS.spielberichtDropped)).not.toBeNull();
  });
});

// The harm: a name nobody can hold against a shirt, or held against the other club's, so a pupil without the consent
// ends up on a public picture.
describe("the people no photo may show", () => {
  it("stand by club and shirt number with what each is and the place refused, the referee last", async () => {
    renderUnderNext(
      <Editor
        withoutEinwilligung={[
          { side: "team2", seat: null, nummer: "4", name: "Jonas Kuhn", website: false, instagram: false },
          { side: "team1", seat: null, nummer: null, name: "Mia Adler", website: false, instagram: false },
          { side: "team1", seat: null, nummer: "10", name: "Ben Busch", website: true, instagram: false },
          { side: "team1", seat: null, nummer: "7", name: "Jonas Kuhn", website: false, instagram: false },
          { side: "team1", seat: "trainer", nummer: null, name: "Tarek Trainer", website: false, instagram: true },
          { side: null, seat: null, nummer: null, name: "Rita Pfiff", website: false, instagram: false },
        ]}
      />,
      AT_ADDRESS,
    );

    const fold = screen.getByRole("button", { name: new RegExp(WORDS.withoutEinwilligung) });
    await userEvent.click(fold);
    const panel = document.getElementById(fold.getAttribute("aria-controls") ?? "");
    const names = [
      ["Ahorn", "7 Jonas Kuhn", "10 Ben BuschNicht auf Instagram", "Mia Adler", "Tarek TrainerTrainer · Nicht auf der Website"],
      ["Eiche", "4 Jonas Kuhn"],
      [COPY.shared.schiedsrichter, "Rita Pfiff"],
    ];
    expect(
      [...(panel?.children ?? [])].map(({ children: [head, rows] }) => [head, ...(rows?.children ?? [])].map((part) => part?.textContent)),
    ).toStrictEqual(names);
  });
});

// The harm: a finished season's match promising with „Noch keine …“ goals and answers that can no longer come.
describe("the editor's empty lists", () => {
  it("say none is to come on a finished season's match, and none yet on an open one", () => {
    const { unmount } = renderUnderNext(<Editor closed={COPY.shared.saison} />, AT_ADDRESS);
    expect(screen.getByText(COPY.shared.empty.unrecorded(COPY.shared.tore))).toBeTruthy();
    expect(screen.getByText(COPY.shared.empty.unrecorded(ADMIN_COPY.confirmations))).toBeTruthy();
    unmount();

    renderUnderNext(<Editor />, AT_ADDRESS);
    expect(screen.getByText(COPY.shared.empty.none(COPY.shared.tore))).toBeTruthy();
    expect(screen.getByText(COPY.shared.empty.none(ADMIN_COPY.confirmations))).toBeTruthy();
  });
});

// The harm: „Angelegt“ said and the match saved at its old ground or at none, so both clubs go to the wrong place.
describe("a venue created from the match", () => {
  it("stands chosen with its rent once its dialog closes, and the save books the match there", async () => {
    const old = { option: { id: "64b000000000000000000005", label: { record: "Halle Ost" } }, price: 20 };
    const created = { option: { id: "64b000000000000000000008", label: { record: "Halle West" } }, price: 35 };
    backend.answerWith(({ method, path }) => (method === "POST" && path === "/spielorte" ? { id: created.option.id } : undefined));
    renderUnderNext(
      <Editor
        values={{ ...STORED, spielort: old.option.id, mietpreis: "20" }}
        // As the action's answer serves the page again, the new venue in its list.
        spielorte={[old, created]}
      />,
      AT_ADDRESS,
    );

    const box = () => screen.getByRole("combobox", { name: new RegExp(COPY.spielplan.fact.spielort) });
    await userEvent.clear(box());
    await userEvent.type(box(), "Halle");
    const create = COPY.shared.withObject(COPY.spielplan.fact.spielort, "create");
    await userEvent.click(screen.getByRole("option", { name: create }));
    const dialog = within(await screen.findByRole("dialog"));
    for (const [label, typed] of [
      [COPY.shared.name, " West"],
      [COPY.shared.mietpreis, "35"],
      [COPY.shared.address.street, "Ulmenring"],
      [COPY.shared.address.houseNumber, "3"],
      [COPY.shared.address.postcode, "60431"],
    ] as const) {
      await userEvent.type(dialog.getByRole("textbox", { name: new RegExp(`^${RegExp.escape(label)}`) }), typed);
    }
    await userEvent.click(dialog.getByRole("button", { name: create }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    expect(box()).toHaveProperty("value", "Halle West");
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.save }));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({
        id: SPIEL_ID,
        version: 3,
        changes: { spielort: created.option.id, mietpreis: "35" },
        adoptsBericht: null,
        showsBericht: 2,
      }),
    );
  });
});

// The harm: the line firing at the wrong figure, so a club is charged past the contract's cap unseen.
describe("the Kostenanteil's cap", () => {
  it.each([
    { mietpreis: "100", payment: "100", share: 100, warned: false },
    { mietpreis: "101", payment: "100", share: 100.5, warned: true },
    // No referee booked: the rent alone passes it.
    { mietpreis: "210", payment: null, share: 105, warned: true },
  ])("warns once a team's share of $share € passes it: $warned", ({ mietpreis, payment, share, warned }) => {
    const booking = payment === null ? {} : { schiedsrichter: "64b000000000000000000006", payment };
    const values = { ...STORED, spielort: "64b000000000000000000005", mietpreis, ...booking };
    renderUnderNext(<Editor values={values} />, AT_ADDRESS);

    // The amounts keep their no-break spaces, which the default normaliser would collapse.
    const line = screen.queryByText(WORDS.kostenanteilOverCap(share, 100), {
      normalizer: getDefaultNormalizer({ collapseWhitespace: false }),
    });
    expect(line !== null).toBe(warned);
  });
});

// The harm: a booking no save judges any more, such as one whose referee's club the bracket fielded since, standing
// unseen until match day.
describe("the booked referee's note", () => {
  it("stands under the box while it holds the stored booking, and goes once another referee is picked", async () => {
    const stored = "64b000000000000000000006";
    const schiedsrichter = [
      { option: { id: stored, label: { record: "Kiefer" } }, price: 25 },
      { option: { id: "64b000000000000000000007", label: { record: "Linde" } }, price: 25 },
    ];
    renderUnderNext(
      <Editor
        values={{ ...STORED, schiedsrichter: stored, payment: "25" }}
        schiedsrichter={schiedsrichter}
        bookedRefusal={COPY.shared.state.withoutSchein}
      />,
      AT_ADDRESS,
    );
    expect(screen.queryByText(COPY.shared.state.withoutSchein)).not.toBeNull();

    const box = screen.getByRole("combobox", { name: new RegExp(COPY.shared.schiedsrichter) });
    await userEvent.clear(box);
    await userEvent.type(box, "Linde");
    await userEvent.click(screen.getByRole("option", { name: /Linde/ }));

    expect(screen.queryByText(COPY.shared.state.withoutSchein)).toBeNull();
  });
});

// The harm: a referee with no fee of their own booked at the fee of the one picked before them, which the save accepts
// and mails half of to each club.
describe("the referee's fee box", () => {
  it("empties once a referee with no fee is picked, so the save asks for one", async () => {
    const stored = "64b000000000000000000006";
    const schiedsrichter = [
      { option: { id: stored, label: { record: "Kiefer" } }, price: 25 },
      { option: { id: "64b000000000000000000007", label: { record: "Linde" } }, price: null },
    ];
    renderUnderNext(
      <Editor
        values={{ ...STORED, schiedsrichter: stored, payment: "25" }}
        schiedsrichter={schiedsrichter}
      />,
      AT_ADDRESS,
    );
    const fee = () => document.querySelector<HTMLInputElement>('input[name="payment"]')?.value;
    expect(fee()).toBe("25");

    const box = screen.getByRole("combobox", { name: new RegExp(COPY.shared.schiedsrichter) });
    await userEvent.clear(box);
    await userEvent.type(box, "Linde");
    await userEvent.click(screen.getByRole("option", { name: /Linde/ }));

    expect(fee()).toBe("");
  });
});

describe("the Sonderereignis select", () => {
  // The harm: a forfeit named for the other club gives the win to the one that stayed away, and mails both clubs so; or
  // one closed for want of a club standing in the form.
  it("names each forfeit by the club it goes against, and opens it once the missing club is picked", async () => {
    const teams = [
      { id: "64b000000000000000000003", name: "Ahorn", shorthand: "AHO" },
      { id: "64b000000000000000000004", name: "Eiche", shorthand: "EIC" },
    ];
    renderUnderNext(
      <Editor
        values={{ ...STORED, team2: null }}
        teams={teams}
      />,
      AT_ADDRESS,
    );
    const closed = async () => {
      await userEvent.click(screen.getByRole("button", { name: new RegExp(COPY.spielplan.sonderereignis.label) }));
      const options = screen.getAllByRole("option").filter((option) => option.getAttribute("aria-disabled") === "true");
      await userEvent.keyboard("{Escape}");
      return options.map((option) => option.dataset.key);
    };

    expect(await closed()).toStrictEqual(["nichtantreten_team1", "nichtantreten_team2", "spielverlust_team1", "spielverlust_team2"]);
    await userEvent.click(screen.getByRole("button", { name: new RegExp(COPY.shared.teamPair.team2) }));
    await userEvent.click(screen.getByRole("option", { name: "Eiche" }));
    expect(await closed()).toStrictEqual([]);

    const posted = [...document.querySelectorAll<HTMLOptionElement>('select[name="sonderereignis"] option')];
    const { nichtantreten } = COPY.spielplan.sonderereignis;
    expect(Object.fromEntries(posted.map(({ value, textContent }) => [value, textContent]))).toMatchObject({
      nichtantreten_team1: nichtantreten({ record: "Ahorn" }),
      nichtantreten_team2: nichtantreten({ record: "Eiche" }),
      spielverlust_team1: WORDS.spielverlust({ record: "Ahorn" }),
      spielverlust_team2: WORDS.spielverlust({ record: "Eiche" }),
    });
  });

  // The harm: an event set on a match by mistake that the editor cannot take back, „Keines“ picked and nothing changing.
  it("takes „Keines“ back as chosen after an event, posting and saving it as the empty entry", async () => {
    renderUnderNext(<Editor values={{ ...STORED, sonderereignis: "abgebrochen" }} />, AT_ADDRESS);
    const { label, none, ausgefallen } = COPY.spielplan.sonderereignis;
    const trigger = () => screen.getByRole("button", { name: new RegExp(label) });

    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole("option", { name: ausgefallen }));
    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole("option", { name: none }));

    expect(trigger().textContent).toContain(none);
    expect(document.querySelector<HTMLSelectElement>('select[name="sonderereignis"]')?.value).toBe("");
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.save }));
    // The save reads the empty entry as no event.
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({ id: SPIEL_ID, version: 3, changes: { sonderereignis: "" }, adoptsBericht: null, showsBericht: 2 }),
    );
  });
});
