// @vitest-environment jsdom
import { useState } from "react";

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { COPY } from "@/core/copy/shared";
import { renderUnderNext } from "@/test-support/nextContexts";

import { Aufstellung } from "./Aufstellung";
import { HeldForm } from "./HeldForm";

import type { FLAufstellungFormation } from "@/core/generated/client/types";
import type { NextContexts } from "@/test-support/nextContexts";
import type { AufstellungSpieler, AufstellungValue, AufstellungWords, NamelessEntry } from "./Aufstellung";
import type { FieldFaults } from "./HeldForm";

const AT_ADDRESS: NextContexts = { pathname: "/area/team/aho/2027/spiele/spiel-1", params: {} };

const MAX = 11;
const WORDS: AufstellungWords = {
  picked: COPY.shared.spieler,
  none: { kind: "none", plural: COPY.shared.spieler },
  noKader: { kind: "none", plural: COPY.shared.kader, one: true },
};
const LINE_UP = COPY.shared.verb.lineUp;
const LAST = COPY.shared.withObject(COPY.aufstellung.last, "adopt");
const NOMINEE_LOCKED = COPY.aufstellung.nomineeLocked(MAX);

const [TOR, ABWEHR, MITTELFELD, ANGRIFF] = ["Tor", "Abwehr", "Mittelfeld", "Angriff"] as const;

const nameOf = (nummer: number) => `Spieler ${String(nummer)}`;
const idOf = (nummer: number) => `p${String(nummer)}`;
/** A mark's name as a screen reader hears it: the number in its circle, then the whole name. */
const markOf = (nummer: number) => `${String(nummer)} ${nameOf(nummer)}`;

/** A regular pupil of the squad, numbered, at a position. */
const pupil = (nummer: number, position: string = ABWEHR): AufstellungSpieler => ({
  id: idOf(nummer),
  name: { record: nameOf(nummer) },
  short: { record: `S. ${String(nummer)}` },
  nummer,
  position: { record: position },
});

const nominee = (nummer: number): AufstellungSpieler => ({ ...pupil(nummer), nominee: true });

/** A line-up of `formation`: each pupil by number on the spot given, the rest free, and the bench. */
const lineUp = (spots: Record<number, number>, bench: number[] = [], formation: FLAufstellungFormation = "4-4-2"): AufstellungValue => ({
  formation,
  spots: Array.from({ length: MAX }, (_, slot) => (spots[slot] === undefined ? "" : idOf(spots[slot]))),
  bench: bench.map(idOf).sort(),
});

/** The block over a value held as its page's editor holds it, `seen` taking each value it raises. */
function Held({
  spieler,
  start,
  seen,
  nameless = [],
  last = null,
  faults,
  readOnly = false,
}: {
  spieler: AufstellungSpieler[];
  start: AufstellungValue;
  seen?: (value: AufstellungValue) => void;
  nameless?: ReadonlyArray<NamelessEntry>;
  last?: AufstellungValue | null;
  faults?: FieldFaults;
  readOnly?: boolean;
}) {
  const [value, setValue] = useState(start);
  return (
    <HeldForm
      rules={{}}
      fieldErrors={faults}
      isBusy={false}
      onSend={() => undefined}>
      <Aufstellung
        boxOf={(id) => `spieler.${id}`}
        spieler={spieler}
        value={value}
        nameless={nameless}
        onChange={(next) => {
          setValue(next);
          seen?.(next);
        }}
        last={last}
        startersMax={MAX}
        words={WORDS}
        readOnly={readOnly}
      />
    </HeldForm>
  );
}

beforeEach(() => {
  // A rail's width, where a spot's list opens as a pop-over: jsdom has none of the observers the phone's sheet uses.
  vi.spyOn(window, "matchMedia").mockImplementation((media) => Object.assign(new EventTarget(), { media, matches: true }) as MediaQueryList);
});

/** The page, a line or a list, by the two queries the cases ask of it. */
type Scope = Pick<typeof screen, "getByRole" | "getAllByRole">;

/** The line of the pitch a screen reader hears by its position. */
const line = (name: string) => within(screen.getByRole("group", { name }));
/** Opens the list of the spot or mark `control` names, in `scope`, and answers the pop-over, its head and its list. */
async function open(scope: Scope, control: string) {
  // The first such control, which a line or the page holds.
  await userEvent.click(scope.getAllByRole("button", { name: control })[0] as HTMLElement);
  return within(screen.getByRole("dialog"));
}
const choose = (list: Scope, nummer: number) => userEvent.click(list.getByRole("option", { name: nameOf(nummer) }));

describe("a line-up's spots", () => {
  // The harm: a pupil placed twice, or lost: a pupil chosen for a spot still standing where he stood, or the spot's
  // holder vanishing from the line-up.
  it("place the pupil chosen and take him out of where he stood, the holder taking his place", async () => {
    const seen = vi.fn();
    renderUnderNext(
      <Held
        spieler={[pupil(1, TOR), pupil(12, TOR), pupil(13)]}
        start={lineUp({}, [12])}
        seen={seen}
      />,
      AT_ADDRESS,
    );

    await choose(await open(line(TOR), LINE_UP), 1);
    expect(seen).toHaveBeenLastCalledWith(lineUp({ 0: 1 }, [12]));

    // The keeper's own spot, given to the pupil on the bench: the two change places.
    await choose(await open(line(TOR), markOf(1)), 12);
    expect(seen).toHaveBeenLastCalledWith(lineUp({ 0: 12 }, [1]));
  });

  // The harm: a nominee named past the gap, which the save refuses with nothing on the spot saying why, and which only a
  // contact who counts the regular pupils sees coming.
  it("lock a nominee the regular pupils leave no gap for, with the reason, and name him while they leave one", async () => {
    const seen = vi.fn();
    const regulars = Array.from({ length: 11 }, (_, index) => pupil(index + 1));
    const tenStart = Object.fromEntries(Array.from({ length: 10 }, (_, slot) => [slot, slot + 1]));
    // The nominee fits the attack, and the regular pupil numbered after him does not.
    const squad = [...regulars, { ...nominee(20), position: { record: ANGRIFF } }, pupil(21)];
    const { unmount } = renderUnderNext(
      <Held
        spieler={squad}
        start={lineUp(tenStart, [11])}
        seen={seen}
      />,
      AT_ADDRESS,
    );

    // Eleven regular pupils named: the nominee's row stands locked after the pupils to choose, and a press names nobody.
    const locked = await open(line(ANGRIFF), LINE_UP);
    const rest = within(locked.getByRole("group", { name: new RegExp(COPY.aufstellung.rest) }));
    expect(rest.getAllByRole("option").at(-1)).toBe(rest.getByRole("option", { name: nameOf(20) }));
    await userEvent.click(locked.getByRole("option", { name: nameOf(20), description: new RegExp(NOMINEE_LOCKED) }));
    expect(seen).not.toHaveBeenCalled();
    unmount();

    // Ten named leave him the eleventh place.
    renderUnderNext(
      <Held
        spieler={squad}
        start={lineUp(tenStart)}
        seen={seen}
      />,
      AT_ADDRESS,
    );
    await choose(await open(line(ANGRIFF), LINE_UP), 20);
    expect(seen).toHaveBeenLastCalledWith(lineUp({ ...tenStart, 10: 20 }));
  });

  // The harm: a played match's erased starter moved or overwritten, which the write refuses as a spot held twice, or
  // which records another pupil where he played.
  it("keep a nameless starter on his spot, read-only, which no choice takes", async () => {
    const seen = vi.fn();
    renderUnderNext(
      <Held
        spieler={[pupil(2), pupil(3)]}
        start={lineUp({})}
        nameless={[{ starts: true, slot: 0 }]}
        seen={seen}
      />,
      AT_ADDRESS,
    );

    expect(line(TOR).getByText(COPY.shared.anonymous, { ignore: "[aria-hidden]" })).toBeTruthy();
    expect(line(TOR).queryByRole("button")).toBeNull();

    // Without a formation a pupil added takes the first spot the nameless starter leaves.
    await userEvent.click(screen.getByRole("button", { name: new RegExp(COPY.aufstellung.formation) }));
    await userEvent.click(screen.getByRole("option", { name: COPY.aufstellung.formations.ohne }));
    // The Startelf's „+“, which stands before the bench's.
    await choose(await open(screen, LINE_UP), 2);
    expect(seen).toHaveBeenLastCalledWith(lineUp({ 1: 2 }, [], "ohne"));
  });

  // The harm: a pupil lost or placed twice in a swap between two starters, or a starter moved to a free spot still
  // holding his old one.
  it("change two starters' places from a held spot's „Startelf“, and move one to a free spot, freeing his old one", async () => {
    const seen = vi.fn();
    renderUnderNext(
      <Held
        spieler={[pupil(2), pupil(3)]}
        start={lineUp({ 1: 2, 2: 3 })}
        seen={seen}
      />,
      AT_ADDRESS,
    );

    const held = await open(line(ABWEHR), markOf(2));
    await userEvent.click(within(held.getByRole("group", { name: new RegExp(COPY.shared.startelf) })).getByRole("option", { name: nameOf(3) }));
    expect(seen).toHaveBeenLastCalledWith(lineUp({ 1: 3, 2: 2 }));

    const free = await open(line(MITTELFELD), LINE_UP);
    await userEvent.click(within(free.getByRole("group", { name: new RegExp(COPY.shared.startelf) })).getByRole("option", { name: nameOf(3) }));
    expect(seen).toHaveBeenLastCalledWith(lineUp({ 2: 2, 5: 3 }));
  });

  // The harm: a keyboard user's focus falls to the page's start each time a spot is filled, eleven times a line-up, or
  // lands on another pupil's mark, whose list then takes that pupil off the bench.
  it("hand the focus back to the pupil a choice placed, to a „+“ while it stands, and to the place a removal emptied", async () => {
    const { unmount } = renderUnderNext(
      <Held
        spieler={[pupil(1, TOR), pupil(2), pupil(9)]}
        start={lineUp({}, [9])}
      />,
      AT_ADDRESS,
    );

    line(TOR).getByRole("button", { name: LINE_UP }).focus();
    await userEvent.keyboard("{Enter}");
    // The list's first row, where the keys choose.
    await waitFor(() => expect(document.activeElement).toBe(screen.getAllByRole("option")[0]));
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(document.activeElement).toBe(line(TOR).getByRole("button", { name: markOf(1) })));

    // A pupil the bench orders before the one on it, added through its „+“, the last control of the block.
    const benchPlus = () => screen.getAllByRole("button", { name: LINE_UP }).at(-1);
    benchPlus()?.focus();
    await userEvent.keyboard("{Enter}");
    await choose(screen, 2);
    await waitFor(() => expect(document.activeElement).toBe(benchPlus()));

    // The bench's last mark taken out, its place now the „+“.
    screen.getByRole("button", { name: markOf(9) }).focus();
    await userEvent.keyboard("{Enter}");
    await userEvent.click(screen.getByRole("button", { name: COPY.shared.verb.remove }));
    await waitFor(() => expect(document.activeElement).toBe(benchPlus()));
    unmount();

    // The eleventh starter of a line-up without a formation, on the fourth spot, after whom its row holds no „+“.
    const eleven = Array.from({ length: MAX }, (_, index) => pupil(index + 1));
    const tenStart = Object.fromEntries(eleven.flatMap((_, slot) => (slot === 3 ? [] : [[slot, slot + 1]])));
    const ohne = renderUnderNext(
      <Held
        spieler={eleven}
        start={lineUp(tenStart, [], "ohne")}
      />,
      AT_ADDRESS,
    );
    screen.getAllByRole("button", { name: LINE_UP })[0]?.focus();
    await userEvent.keyboard("{Enter}");
    await choose(screen, 4);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: markOf(4) })));
    ohne.unmount();

    // A pupil the bench orders after the others, in the place of its first.
    renderUnderNext(
      <Held
        spieler={[3, 7, 9, 12].map((nummer) => pupil(nummer))}
        start={lineUp({}, [3, 7, 9])}
      />,
      AT_ADDRESS,
    );
    screen.getByRole("button", { name: markOf(3) }).focus();
    await userEvent.keyboard("{Enter}");
    await choose(screen, 12);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: markOf(12) })));
  });

  // The harm: a coach sees no sign on a spot whose pupil the save refuses, a refused pupil, a nominee the regular pupils
  // leave no gap for or one the squad no longer holds, or a sign with no reason anywhere, and learns it from the save.
  it("mark a spot whose pupil needs acting on with the warning, its reason in the spot's list and its description", async () => {
    const regulars = Array.from({ length: 11 }, (_, index) => pupil(index + 1));
    const tenStart = Object.fromEntries(Array.from({ length: 10 }, (_, slot) => [slot, slot + 1]));
    // A placeholder of the catalogue's, told apart from the other two reasons.
    const GONE = COPY.aufstellung.lockedLine;
    const marked = (readOnly: boolean) => (
      <Held
        spieler={[...regulars.map((one) => (one.nummer === 3 ? { ...one, gone: GONE } : one)), nominee(20)]}
        start={lineUp({ ...tenStart, 10: 20 }, [11])}
        faults={{ [`spieler.${idOf(2)}`]: COPY.kader.deregistered }}
        readOnly={readOnly}
      />
    );
    const { unmount } = renderUnderNext(marked(true), AT_ADDRESS);
    // Nobody can act on a closed line-up.
    expect(document.querySelector(".lucide-triangle-alert")).toBeNull();
    unmount();

    renderUnderNext(marked(false), AT_ADDRESS);

    // The spot shows the name and the warning, no reason, and describes its control with the reason.
    const warned = (scope: Scope, nummer: number, reason: string) => {
      const button = scope.getByRole("button", { name: markOf(nummer), description: reason });
      expect(within(button).getByText(`S. ${String(nummer)}`)).toBeTruthy();
      expect(within(button).queryByText(reason, { ignore: "[hidden]" })).toBeNull();
      expect(button.querySelector(".lucide-triangle-alert")).not.toBeNull();
    };
    warned(line(ANGRIFF), 20, NOMINEE_LOCKED);
    warned(line(ABWEHR), 2, COPY.kader.deregistered);
    warned(line(ABWEHR), 3, GONE);
    const plain = line(ABWEHR).getByRole("button", { name: markOf(4) });
    expect(plain.getAttribute("aria-describedby")).toBeNull();
    expect(plain.querySelector(".lucide-triangle-alert")).toBeNull();

    // Over the spot's list stands its own pupil with the reason, whom the list does not offer.
    const list = await open(line(ANGRIFF), markOf(20));
    expect(list.getByRole("heading", { name: nameOf(20) })).toBeTruthy();
    expect(list.getByText(NOMINEE_LOCKED)).toBeTruthy();
    expect(list.queryByRole("option", { name: nameOf(20) })).toBeNull();
  });

  // The harm: a line-up stored without a formation holds its starters in list order, so a formation chosen after
  // taking it over puts a defender in goal and the keepers in midfield, which a coach saving unawares publishes.
  it("seat the starters of a line-up without a formation by their position once a formation is chosen", async () => {
    const seen = vi.fn();
    const squad = [
      ...[1, 12].map((nummer) => pupil(nummer, TOR)),
      ...[2, 3, 4].map((nummer) => pupil(nummer, ABWEHR)),
      ...[6, 7, 8, 9].map((nummer) => pupil(nummer, MITTELFELD)),
      ...[10, 11].map((nummer) => pupil(nummer, ANGRIFF)),
    ];
    renderUnderNext(
      <Held
        spieler={squad}
        start={lineUp({})}
        seen={seen}
        last={lineUp([7, 12, 10, 2, 9, 1, 11, 3, 6, 4, 8], [], "ohne")}
      />,
      AT_ADDRESS,
    );

    await userEvent.click(screen.getByRole("button", { name: new RegExp(COPY.aufstellung.formation) }));
    await userEvent.click(screen.getByRole("button", { name: LAST }));
    await userEvent.click(screen.getByRole("button", { name: new RegExp(COPY.aufstellung.formation) }));
    await userEvent.click(screen.getByRole("option", { name: COPY.aufstellung.formations["4-4-2"] }));
    // Each line by shirt number; the second keeper, whom no line of his position has room for, on the spot left.
    expect(seen).toHaveBeenLastCalledWith(lineUp({ 0: 1, 1: 2, 2: 3, 3: 4, 4: 12, 5: 6, 6: 7, 7: 8, 8: 9, 9: 10, 10: 11 }));
  });

  // The harm: a formation changed with the eleven standing leaves each on his spot's number, which is another line there:
  // a midfielder in attack and a forward in midfield, which a coach saving unawares publishes.
  it("seat the starters by their position on another formation, and as they stood on the one left last", async () => {
    const seen = vi.fn();
    const squad = [
      pupil(1, TOR),
      ...[2, 3, 4, 5].map((nummer) => pupil(nummer, ABWEHR)),
      ...[7, 8, 9].map((nummer) => pupil(nummer, MITTELFELD)),
      ...[6, 10, 11].map((nummer) => pupil(nummer, ANGRIFF)),
    ];
    const start = lineUp({ 0: 1, 1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 6: 7, 7: 8, 8: 9, 9: 10, 10: 11 });
    renderUnderNext(
      <Held
        spieler={squad}
        start={start}
        seen={seen}
      />,
      AT_ADDRESS,
    );
    const change = async (formation: FLAufstellungFormation) => {
      await userEvent.click(screen.getByRole("button", { name: new RegExp(COPY.aufstellung.formation) }));
      await userEvent.click(screen.getByRole("option", { name: COPY.aufstellung.formations[formation] }));
    };

    await change("4-3-3");
    expect(seen).toHaveBeenLastCalledWith(lineUp({ 0: 1, 1: 2, 2: 3, 3: 4, 4: 5, 5: 7, 6: 8, 7: 9, 8: 6, 9: 10, 10: 11 }, [], "4-3-3"));
    await change("4-4-2");
    expect(seen).toHaveBeenLastCalledWith(start);
  });

  // The harm: pupils without a shirt number stand in „Nicht aufgestellt“ as identical grey figures nobody tells apart.
  it("mark a pupil without a shirt number by his initials in the row of the pupils not lined up", () => {
    const unnumbered = (id: string, name: string): AufstellungSpieler => ({
      id,
      name: { record: name },
      short: { record: name },
      nummer: null,
    });
    renderUnderNext(
      <Held
        spieler={[unnumbered("lb", "Lea Bauer"), unnumbered("mr", "Max Roth")]}
        start={lineUp({})}
      />,
      AT_ADDRESS,
    );

    expect(screen.getByText("LB")).toBeTruthy();
    expect(screen.getByText("MR")).toBeTruthy();
  });

  // The harm: a keyboard user stepping the closed „Formation“ select past its last choice replaces the whole unsaved draft
  // with the last line-up, while the select still reads the formation it read.
  it("take over the last line-up from the act's own button alone, never by a key stepping through the formations", async () => {
    const seen = vi.fn();
    renderUnderNext(
      <Held
        spieler={[pupil(1, TOR), pupil(2)]}
        start={lineUp({ 0: 1 }, [], "ohne")}
        seen={seen}
        last={lineUp({ 0: 2 })}
      />,
      AT_ADDRESS,
    );

    screen.getByRole("button", { name: new RegExp(COPY.aufstellung.formation) }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(seen).not.toHaveBeenCalled();

    // Opened by the keys, the act is the stop after the list.
    await userEvent.keyboard("{Enter}");
    await userEvent.tab();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: LAST }));
    await userEvent.keyboard("{Enter}");
    expect(seen).toHaveBeenLastCalledWith(lineUp({ 0: 2 }));
  });
});
