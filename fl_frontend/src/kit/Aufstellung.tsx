"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Button as AriaButton } from "react-aria-components/Button";

import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";

import { card, columnHead } from "./cardStyles";
import { EmptyState } from "./EmptyState";
import { FREE } from "./freeSpot";
import { useFieldFaults } from "./HeldForm";
import { Menu } from "./Menu";
import { MarkDisc, MarkFace, markLook, markRow, Pitch } from "./Pitch";
import { Select } from "./Select";
import { Tooltip } from "./Tooltip";
import { tv } from "./tv";
import { useDesktop } from "./useDesktop";

import type { Copy, Words } from "@/core/copy";
import type { FLAufstellungFormation } from "@/core/generated/client/types";
import type { PressEvent } from "react-aria-components/Button";
import type { ChipProps } from "./Chip";
import type { EmptyStateProps } from "./EmptyState";
import type { MenuEntry, MenuGroup } from "./Menu";
import type { PitchLines } from "./Pitch";
import type { RolleMarkProps } from "./RolleMark";

const aufstellung = tv({
  slots: {
    card: card().root(),
    // A block among an editor's boxes, so its head stands in the 16 px every box of the editor pads its head with.
    band: card().head({ class: "py-4" }),
    title: card().title(),
    count: card().count(),
    body: card().body({ class: "@container w-full" }),
    field: "border-b border-border p-4",
    // The bench beside the pitch from a 42-rem box, the pitch in a card's column.
    parts: "@2xl:grid @2xl:grid-cols-[minmax(0,var(--container-card))_minmax(0,1fr)]",
    side: "@2xl:border-s @2xl:border-border",
    subhead: columnHead({ inset: "rows" }).text({ class: `flex items-center justify-between ${columnHead().rule()}` }),
    // One row of overlapping circles, the last of them „+N“ where the squad outnumbers its places.
    stack: "flex items-center p-4",
    more: "flex size-10 shrink-0 items-center justify-center rounded-full border border-border-control bg-bg-card font-numeric text-xs font-semibold text-fg-muted not-first:-ms-1.5",
  },
  variants: {
    // The bench under the „Ohne Formation“ row, which a hairline parts from it.
    parted: { true: { subhead: "border-t" } },
  },
});

/**
 * The formation, the eleven spots by `slot` with an empty id where free, and the bench sorted, since the editor
 * compares arrays place by place.
 */
export type AufstellungValue = {
  formation: FLAufstellungFormation;
  spots: ReadonlyArray<string>;
  bench: ReadonlyArray<string>;
};

/** One pupil of the squad, or one a stored line-up still names. */
export type AufstellungSpieler = {
  id: string;
  /** The whole name, which a spot's list and a screen reader say. */
  name: Words;
  /** The name under a mark: the first name and the surname's initial. */
  short: Words;
  /** The shirt number, which orders every list and stands in the circle; a pupil with none stands after the numbered ones. */
  nummer: number | null;
  /** The squad's position, at the end of the pupil's row in a spot's list, which lists the spot's own line first. */
  position?: Words;
  /** The role the pupil holds in the squad: the armband on the circle and the boxed letter after the name. */
  mark?: RolleMarkProps;
  chip?: ChipProps;
  /**
   * Registered after the season began: named only while fewer regular pupils than `startersMax` are, and no more of
   * them than that gap leaves.
   */
  nominee?: boolean;
  /** What a pupil the squad no longer holds is, the reason his mark warns with; once taken out, no list offers him again. */
  gone?: Copy;
};

/** Every word the block shows, the caller's. */
export type AufstellungWords = {
  /** The line-up's card. */
  picked: Copy;
  /** The squad's pupils the line-up does not name: their card, and a spot's list's first group. */
  rest: Copy;
  startelf: Copy;
  bank: Copy;
  /** The select's label. */
  formation: Copy;
  /** The select's act taking over the club's last line-up. */
  last: Copy;
  /** A free spot's and a „+“'s name and tooltip, and the name of the list they open. */
  lineUp: Copy;
  /** The entry taking a pupil out of the line-up. */
  remove: Copy;
  /** In the line-up's place while it names nobody and nobody may change it. */
  none: EmptyStateProps;
  /** In the other card's place where the team has no squad. */
  noKader: EmptyStateProps;
  /** Why a nominee cannot be named. */
  nomineeLocked: Copy;
  /** The name of an entry naming nobody: a pupil erased after the match was played, whose place stands. */
  anonymous: Words;
};

/** An entry of the stored line-up naming nobody, a pupil erased after the match was played: whether they started, and their spot. */
export type NamelessEntry = { starts: boolean; slot: number | null };

/** A formation to choose: its label, and its lines on the pitch, `null` for the choice drawing none. */
export type FormationChoice = { id: FLAufstellungFormation; label: Copy; lines: PitchLines | null };

/** The club's last line-up: its formation, each named starter on the spot he held, and the pupils it named on the bench. */
export type LastAufstellung = {
  formation: FLAufstellungFormation;
  spieler: ReadonlyArray<{ id: string; slot: number | null }>;
  bench: ReadonlyArray<string>;
};

/** Where a pupil stands in a line-up: on a spot, on the bench, or in neither. */
type Place = { in: "slot"; slot: number } | { in: "bench" } | { in: "rest" };

const placeOf = (value: AufstellungValue, id: string): Place => {
  const slot = value.spots.indexOf(id);
  if (slot >= 0) return { in: "slot", slot };
  return value.bench.includes(id) ? { in: "bench" } : { in: "rest" };
};

const samePlace = (one: Place, other: Place) => one.in === other.in && (one.in !== "slot" || (other.in === "slot" && one.slot === other.slot));

const named = (value: AufstellungValue) => [...value.spots.filter((id) => id !== FREE), ...value.bench];

/**
 * `pupil` to `to`, and whoever held `to` to where `pupil` stood: a pupil chosen for a held spot changes places with its
 * holder, so one taken from „Nicht aufgestellt“ sends the holder there, and nobody is ever placed twice or lost.
 */
function moved(value: AufstellungValue, pupil: string, to: Place, holder: string | null): AufstellungValue {
  const from = placeOf(value, pupil);
  const spots = [...value.spots];
  const bench = value.bench.filter((id) => id !== pupil && id !== holder);
  if (from.in === "slot") spots[from.slot] = holder !== null && to.in !== "slot" ? holder : FREE;
  if (to.in === "slot") {
    if (holder !== null && from.in === "bench") bench.push(holder);
    if (holder !== null && from.in === "slot") spots[from.slot] = holder;
    spots[to.slot] = pupil;
  }
  if (to.in === "bench") {
    if (holder !== null && from.in === "bench") bench.push(holder);
    bench.push(pupil);
  }
  return { ...value, spots, bench: bench.sort() };
}

/** `holder` out of the line-up, into „Nicht aufgestellt“. */
const removed = (value: AufstellungValue, holder: string): AufstellungValue => ({
  ...value,
  spots: value.spots.map((id) => (id === holder ? FREE : id)),
  bench: value.bench.filter((id) => id !== holder),
});

/** How many start: the spots `value` fills and the nameless entries that started, as the write counts them. */
export const aufstellungStarters = (value: AufstellungValue, nameless: ReadonlyArray<NamelessEntry>) =>
  value.spots.filter((id) => id !== FREE).length + nameless.filter((entry) => entry.starts).length;

/**
 * How many pupils stand elsewhere in the draft than in the stored line-up, and the formation where it changed: the
 * changes an editor counts for it, where its changed fields are three at the most however many pupils moved.
 */
export function aufstellungMoves(stored: AufstellungValue, draft: AufstellungValue): number {
  const moves = [...new Set([...named(stored), ...named(draft)])].filter((id) => !samePlace(placeOf(stored, id), placeOf(draft, id)));
  return moves.length + (stored.formation === draft.formation ? 0 : 1);
}

/** A pupil with no number stands after the numbered ones, in the order given. */
const byNummer = (one: AufstellungSpieler, other: AufstellungSpieler) =>
  one.nummer === other.nummer ? 0 : one.nummer === null ? 1 : other.nummer === null ? -1 : one.nummer - other.nummer;

/** A circle of the stack is 40 px, and each further one adds 34, overlapping the one before by 6. */
const CIRCLE = 40;
const STEP = 34;

/** How many circles the row holds at its width, measured once the page runs and again as the width changes. */
function useStackRoom() {
  const row = useRef<HTMLDivElement>(null);
  // A 360-px phone's room until measured, which only the row's length changes, never its height.
  const [holds, setHolds] = useState(8);
  useEffect(() => {
    const element = row.current;
    if (element === null) return;
    const measure = () => setHolds(Math.max(2, Math.floor((element.clientWidth - CIRCLE) / STEP) + 1));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { row, holds };
}

/**
 * „Nicht aufgestellt“ as one row of overlapping circles, hidden from a screen reader, since a spot's list names each of
 * them and a row read in part would sound whole.
 */
function Stack({ rest }: { rest: ReadonlyArray<AufstellungSpieler> }) {
  const { row, holds } = useStackRoom();
  const shown = rest.length > holds ? holds - 1 : rest.length;
  const s = aufstellung();
  return (
    <div
      aria-hidden
      className={s.stack()}>
      <div
        ref={row}
        className="flex min-w-0 flex-1 items-center overflow-hidden">
        {rest.slice(0, shown).map((pupil) => (
          <MarkDisc
            key={pupil.id}
            nummer={pupil.nummer}
            name={pupil.name}
          />
        ))}
        {rest.length > shown && <span className={s.more()}>{COPY.aufstellung.more(rest.length - shown)}</span>}
      </div>
    </div>
  );
}

type AufstellungProps = {
  /** The squad, and every pupil `value` names: a named one the squad no longer holds carries `gone`. */
  spieler: ReadonlyArray<AufstellungSpieler>;
  value: AufstellungValue;
  /**
   * The stored entries naming nobody, which the club fielded: each stands read-only on its spot or the bench and counts
   * as the write counts it, and `value` never holds one, since every save keeps them as stored.
   */
  nameless: ReadonlyArray<NamelessEntry>;
  onChange: (value: AufstellungValue) => void;
  /** The select's choices in its order, `value.formation` among them. */
  formations: ReadonlyArray<FormationChoice>;
  /** Each line's name, the keeper's first, in the squad's position words, which a pupil's `position` matches. */
  lineNames: readonly [Words, Words, Words, Words];
  /** The club's last line-up, which the select's act takes over; `null` where the club has none. */
  last: LastAufstellung | null;
  /** How many start at the most, which is also how many regular pupils leave no place for a nominee. */
  startersMax: number;
  words: AufstellungWords;
  /** The line-up as it stands, the editor's lock line saying why once: the marks stand and no press opens a list. */
  readOnly?: boolean;
  /** Past the team's lock, when the line-up is the match's record: a pupil who left the squad since stands in it rightly. */
  pastLock?: boolean;
  /** A named pupil's own box, by which the save refuses that pupil on the pupil's mark. */
  boxOf: (id: string) => string;
};

/**
 * A match's line-up as the pitch a formation draws, the bench and the squad's other pupils: a spot's list names a pupil
 * there, a nominee only while the regular pupils leave a gap.
 */
export function Aufstellung({
  spieler,
  value,
  nameless,
  onChange,
  formations,
  lineNames,
  last,
  startersMax,
  words,
  readOnly = false,
  pastLock = false,
  boxOf,
}: AufstellungProps) {
  const id = useId();
  const faults = useFieldFaults();
  const isDesktop = useDesktop();
  // The spots a change to a formation drawing no lines left, and the formation they stood in, which it stores none of.
  const [kept, setKept] = useState<{ formation: FLAufstellungFormation; spots: ReadonlyArray<string> } | null>(null);

  // How many adds left a „+“ standing: counted off every key, so the „+“ keeps its own as the row before it grows.
  const [added, setAdded] = useState(0);
  /** A row's control by its place among the row's controls, so a removal or a swap leaves the next pupil's or the „+“ there. */
  const controlKey = (place: number) => `control-${String(place - added)}`;

  const byId = new Map(spieler.map((pupil) => [pupil.id, pupil]));
  const lines = formations.find((choice) => choice.id === value.formation)?.lines ?? null;
  const pupilsOf = (ids: Iterable<string>) => [...ids].flatMap((one) => byId.get(one) ?? []).sort(byNummer);
  const inLineUp = new Set(named(value));
  const rest = spieler.filter((pupil) => pupil.gone === undefined && !inLineUp.has(pupil.id)).sort(byNummer);
  const hasKader = spieler.some((pupil) => pupil.gone === undefined);
  const namelessAt = new Map(nameless.flatMap((entry) => (entry.starts && entry.slot !== null ? [[entry.slot, entry] as const] : [])));
  const namelessOnBench = nameless.filter((entry) => !entry.starts);
  const startCount = aufstellungStarters(value, nameless);
  const benchIds = value.bench;
  /** The first spot neither a pupil nor an entry naming nobody holds, -1 where none is left. */
  const firstFreeIn = ({ spots }: AufstellungValue) => spots.findIndex((one, slot) => one === FREE && !namelessAt.has(slot));

  // The nominees' gap: an entry naming nobody holds no squad row, so nothing says it was nominated late, and the write
  // counts it regular.
  const fits = (next: AufstellungValue) => {
    const pupils = named(next).map((one) => byId.get(one));
    const nominees = pupils.filter((pupil) => pupil?.nominee === true).length;
    return nominees <= Math.max(0, startersMax - (pupils.length - nominees + nameless.length));
  };

  /** The name of the line `drawn` puts the spot on, `undefined` where it draws none. */
  const lineNameOf = (slot: number, drawn: PitchLines | null = lines) => {
    let end = 0;
    return lineNames[drawn?.findIndex((size) => (end += size) > slot) ?? -1];
  };
  /** Whether the pupil's squad position is the line's name. */
  const playsOn = (pupil: AufstellungSpieler, line: Words | undefined) =>
    line !== undefined && pupil.position !== undefined && textOf(pupil.position) === textOf(line);
  /** The pupils whose squad position is the spot's line first, then the rest, each part in shirt-number order. */
  const fitFirst = (pupils: ReadonlyArray<AufstellungSpieler>, slot: number | null) => {
    const line = slot === null ? undefined : lineNameOf(slot);
    if (line === undefined) return pupils;
    return [...pupils.filter((pupil) => playsOn(pupil, line)), ...pupils.filter((pupil) => !playsOn(pupil, line))];
  };
  /**
   * Starters held in list order, seated on the spots of `drawn`: those in `keep` stay, each line's free spots take its
   * position's starters by shirt number, and the rest fill the spots left.
   */
  const seated = (formation: FLAufstellungFormation, drawn: PitchLines, keep: ReadonlySet<string>): AufstellungValue => {
    const left = pupilsOf(value.spots.filter((one) => one !== FREE && !keep.has(one)));
    const spots = value.spots.map((one) => (keep.has(one) ? one : FREE));
    const free = spots.flatMap((one, slot) => (one !== FREE || namelessAt.has(slot) ? [] : [slot]));
    const take = (slot: number, pupil: AufstellungSpieler | undefined) => {
      if (pupil === undefined) return;
      spots[slot] = pupil.id;
      left.splice(left.indexOf(pupil), 1);
    };
    for (const slot of free)
      take(
        slot,
        left.find((pupil) => playsOn(pupil, lineNameOf(slot, drawn))),
      );
    for (const slot of free) if (spots[slot] === FREE) take(slot, left[0]);
    return { ...value, formation, spots };
  };
  /**
   * The select's choice: from a formation drawing lines to none its spots are kept, and back to that same formation each
   * starter still on his kept spot stays there; any other change to a formation drawing lines seats by position.
   */
  const chooseFormation = (chosen: string | null) => {
    const choice = formations.find((one) => one.id === chosen);
    if (choice === undefined) return;
    if (lines !== null && choice.lines === null) setKept({ formation: value.formation, spots: value.spots });
    if (lines !== null || choice.lines === null) {
      onChange({ ...value, formation: choice.id });
      return;
    }
    const back = kept?.formation === choice.id ? kept.spots : [];
    onChange(seated(choice.id, choice.lines, new Set(value.spots.filter((one, slot) => one !== FREE && back[slot] === one))));
  };

  /** A pupil's entry in a list choosing for `to`, which `holder` holds; a nominee coming in past the gap is locked. */
  const entryOf = (pupil: AufstellungSpieler, to: Place, holder: string | null): Extract<MenuEntry, { kind: "record" }> => {
    const next = moved(value, pupil.id, to, holder);
    const comesIn = pupil.nominee === true && placeOf(value, pupil.id).in === "rest";
    return {
      kind: "record",
      id: pupil.id,
      label: pupil.name,
      figure: pupil.nummer,
      ...(pupil.mark === undefined ? {} : { mark: pupil.mark }),
      ...(pupil.chip === undefined ? {} : { chip: pupil.chip }),
      ...(pupil.position === undefined ? {} : { end: pupil.position }),
      ...(comesIn && !fits(next) ? { locked: words.nomineeLocked } : {}),
      onAction: () => {
        if (holder === null && (to.in === "bench" || firstFreeIn(next) >= 0)) setAdded(added + 1);
        onChange(next);
      },
    };
  };

  /**
   * The list a spot, a bench mark or a „+“ opens: „Entfernen“ where it holds a pupil, after the pupil's own entry with
   * the reason where he has an issue, then „Nicht aufgestellt“ and the other part of the line-up; on a pitch's spot the
   * other starters too, whose choice changes the two pupils' places.
   */
  const groupsFor = (to: Place, holder: AufstellungSpieler | undefined): Array<ReadonlyArray<MenuEntry> | MenuGroup> => {
    const issue = holder === undefined ? undefined : issueOf(holder);
    const own: MenuEntry[] = holder === undefined || issue === undefined ? [] : [{ ...entryOf(holder, to, holder.id), locked: issue }];
    const remove: MenuEntry = {
      kind: "action",
      label: words.remove,
      onAction: () => holder !== undefined && onChange(removed(value, holder.id)),
    };
    return [...(holder === undefined ? [] : [[...own, remove]]), ...othersFor(to, holder?.id ?? null)];
  };
  /** The pupils a list offers for `to`, which `holder` holds, grouped by where each stands. */
  const othersFor = (to: Place, holder: string | null): MenuGroup[] => {
    const slot = to.in === "slot" && lines !== null ? to.slot : null;
    const starters = { head: words.startelf, pupils: pupilsOf(value.spots.filter((one) => one !== FREE && one !== holder)) };
    const parts = [
      { head: words.rest, pupils: rest },
      to.in === "bench" ? starters : { head: words.bank, pupils: pupilsOf(benchIds.filter((one) => one !== holder)) },
      ...(slot === null ? [] : [starters]),
    ];
    return parts.flatMap(({ head, pupils }) =>
      pupils.length === 0 ? [] : [{ head, entries: fitFirst(pupils, slot).map((pupil) => entryOf(pupil, to, holder)) }],
    );
  };

  const describedBy = (pupil: AufstellungSpieler) => `${id}-${pupil.id}`;
  /**
   * Why someone must act on a placed pupil, the one place it is judged, each case one line: the save's refusal of the
   * pupil, a named nominee the regular pupils leave no gap for, a pupil the squad no longer holds while the match is
   * ahead. Nobody can act on a read-only line-up.
   */
  const issueOf = (pupil: AufstellungSpieler): Copy | undefined => {
    if (readOnly) return undefined;
    const refusal = faults?.[boxOf(pupil.id)];
    if (refusal !== undefined) return refusal;
    if (pupil.nominee === true && !fits(value)) return words.nomineeLocked;
    return pastLock ? undefined : pupil.gone;
  };

  // On a phone the list rises as a sheet over at most 70 % of the screen (`SheetFrame`'s `belowTrigger`), so the
  // pressed spot moves to the middle of the 30 % it leaves above.
  const reveal = ({ target }: PressEvent) => {
    if (isDesktop) return;
    const { top, height } = target.getBoundingClientRect();
    window.scrollBy({ top: top + height / 2 - window.innerHeight * 0.15, behavior: "instant" });
  };

  /**
   * A spot, a bench mark or a „+“, held by `pupil` or by nobody, one control either way, so the button a list closes on
   * stays mounted for React Aria to hand the focus back to, a row's keyed by its place among the row's controls.
   */
  const controlOf = (to: Place, ground: "pitch" | "card", pupil?: AufstellungSpieler) => {
    const issue = pupil === undefined ? undefined : issueOf(pupil);
    const face =
      pupil === undefined ? (
        <MarkFace
          kind="free"
          ground={ground}
        />
      ) : (
        <MarkFace
          kind="pupil"
          ground={ground}
          nummer={pupil.nummer}
          name={pupil.short}
          spoken={pupil.name}
          {...(pupil.mark === undefined ? {} : { mark: pupil.mark })}
          {...(issue === undefined ? {} : { issue: { id: describedBy(pupil), reason: issue } })}
        />
      );
    const look = { ground };
    const groups = groupsFor(to, pupil);
    // Read-only, or a „+“ with nobody left to name: the mark alone, a free one an empty circle the bench leaves out.
    if (readOnly || groups.length === 0) {
      if (pupil === undefined && to.in === "bench") return null;
      return (
        <span
          aria-hidden={pupil === undefined}
          className={markLook(look)}>
          {face}
        </span>
      );
    }
    return (
      <Menu
        label={words.lineUp}
        trigger={
          <Tooltip
            label={words.lineUp}
            isDisabled={pupil !== undefined}>
            <AriaButton
              data-kit-focus="ring"
              aria-label={pupil === undefined ? words.lineUp : undefined}
              aria-describedby={issue === undefined || pupil === undefined ? undefined : describedBy(pupil)}
              onPress={reveal}
              className={markLook({ ...look, pressable: true })}>
              {face}
            </AriaButton>
          </Tooltip>
        }
        groups={groups}
        placement="below"
        align="center"
        belowTrigger
      />
    );
  };

  const namelessMark = (ground: "pitch" | "card") => (
    <span className={markLook({ ground })}>
      <MarkFace
        kind="nameless"
        ground={ground}
        name={words.anonymous}
      />
    </span>
  );

  /** What stands on a spot: its pupil, an entry naming nobody, or nobody. */
  const spotOf = (slot: number, ground: "pitch" | "card") => {
    const holder = value.spots[slot] ?? FREE;
    const pupil = byId.get(holder);
    if (pupil !== undefined) return controlOf({ in: "slot", slot }, ground, pupil);
    return namelessAt.has(slot) ? namelessMark(ground) : controlOf({ in: "slot", slot }, ground);
  };

  // The last line-up in place of the draft, leaving out a pupil the squad no longer holds and a nominee the gap has no
  // room for once the regular pupils are placed.
  const adopt = (taken: LastAufstellung) => {
    const held = new Set(namelessAt.keys());
    const inKader = (pupil: string) => byId.has(pupil) && byId.get(pupil)?.gone === undefined;
    const inSquad = taken.spieler.filter((entry) => inKader(entry.id));
    const spots: Array<{ id: string; slot: number }> = [];
    // A starter whose spot a nameless one holds takes a free spot, as one with none does.
    const unplaced: typeof inSquad = [];
    for (const entry of inSquad) {
      if (entry.slot !== null && !held.has(entry.slot)) {
        held.add(entry.slot);
        spots.push({ id: entry.id, slot: entry.slot });
      } else unplaced.push(entry);
    }
    for (const entry of unplaced) {
      const slot = Array.from({ length: startersMax }, (_, index) => index).find((index) => !held.has(index));
      if (slot === undefined) break;
      held.add(slot);
      spots.push({ id: entry.id, slot });
    }
    const onPitch = new Set(spots.map((spot) => spot.id));
    const bench = taken.bench.filter((pupil) => inKader(pupil) && !onPitch.has(pupil)).map((pupil) => ({ id: pupil, slot: null }));
    const regularFirst = [...spots, ...bench].sort(
      (one, other) => Number(byId.get(one.id)?.nominee === true) - Number(byId.get(other.id)?.nominee === true),
    );
    let next: AufstellungValue = {
      formation: taken.formation,
      spots: Array.from({ length: startersMax }, () => FREE),
      bench: [],
    };
    for (const { id: pupil, slot } of regularFirst) {
      const tried =
        slot === null
          ? { ...next, bench: [...next.bench, pupil].sort() }
          : { ...next, spots: next.spots.map((one, index) => (index === slot ? pupil : one)) };
      if (byId.get(pupil)?.nominee !== true || fits(tried)) next = tried;
    }
    setKept(null);
    onChange(next);
  };

  const s = aufstellung();
  const spotsRow = markRow();
  const benchRow = markRow({ beside: true });
  const namedCount = named(value).length + nameless.length;
  const firstFree = firstFreeIn(value);
  const benchPlus = controlOf({ in: "bench" }, "card");
  const benchPupils = pupilsOf(benchIds);
  // The row's spots a pupil or a nameless entry holds, in spot order, and the pupils' among them.
  const rowSlots = value.spots.flatMap((holder, slot) => (byId.has(holder) || namelessAt.has(slot) ? [slot] : []));
  const rowControls = rowSlots.filter((slot) => byId.has(value.spots[slot] ?? FREE));

  const pitchOrRow =
    lines === null ? (
      <>
        <h3 className={s.subhead()}>
          <span>{words.startelf}</span>
          <span className="font-numeric">{startCount}</span>
        </h3>
        <div className={spotsRow.root()}>
          {[
            ...rowSlots.map((slot) => (
              <div
                key={rowControls.includes(slot) ? controlKey(rowControls.indexOf(slot)) : `nameless-${String(slot)}`}
                className={spotsRow.cell()}>
                {spotOf(slot, "card")}
              </div>
            )),
            ...(!readOnly && firstFree >= 0
              ? [
                  <div
                    key={controlKey(rowControls.length)}
                    className={spotsRow.cell()}>
                    {controlOf({ in: "slot", slot: firstFree }, "card")}
                  </div>,
                ]
              : []),
          ]}
        </div>
      </>
    ) : (
      <Pitch
        lines={lines}
        lineNames={lineNames}
        spots={value.spots.map((_, slot) => spotOf(slot, "pitch"))}
      />
    );

  return (
    <>
      <section className={s.card()}>
        <div className={s.band()}>
          <h2 className={s.title()}>{words.picked}</h2>
          <span className={s.count()}>{namedCount}</span>
        </div>
        <div className={s.body()}>
          {readOnly && namedCount === 0 ? (
            <EmptyState {...words.none} />
          ) : (
            <>
              <div className={s.field()}>
                <Select
                  label={words.formation}
                  options={formations.map((choice) => ({ id: choice.id, label: choice.label }))}
                  value={value.formation}
                  onChange={chooseFormation}
                  isLocked={readOnly}
                  {...(!readOnly && last !== null ? { act: { label: words.last, onAction: () => adopt(last) } } : {})}
                />
              </div>
              <div className={s.parts()}>
                <div>{pitchOrRow}</div>
                <div className={s.side()}>
                  <h3 className={aufstellung({ parted: lines === null }).subhead()}>
                    <span>{words.bank}</span>
                    <span className="font-numeric">{benchIds.length + namelessOnBench.length}</span>
                  </h3>
                  <div className={benchRow.root()}>
                    {[
                      ...benchPupils.map((pupil, place) => (
                        <div
                          key={controlKey(place)}
                          className={benchRow.cell()}>
                          {controlOf({ in: "bench" }, "card", pupil)}
                        </div>
                      )),
                      ...namelessOnBench.map((_, place) => (
                        <div
                          key={`nameless-${String(place)}`}
                          className={benchRow.cell()}>
                          {namelessMark("card")}
                        </div>
                      )),
                      ...(benchPlus === null
                        ? []
                        : [
                            <div
                              key={controlKey(benchPupils.length)}
                              className={benchRow.cell()}>
                              {benchPlus}
                            </div>,
                          ]),
                    ]}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </section>
      <section className={s.card()}>
        <div className={s.band()}>
          <h2 className={s.title()}>{words.rest}</h2>
          <span className={s.count()}>{rest.length}</span>
        </div>
        {!hasKader && (
          <div className={s.body()}>
            <EmptyState {...words.noKader} />
          </div>
        )}
        {rest.length > 0 && (
          <div className={s.body()}>
            <Stack rest={rest} />
          </div>
        )}
      </section>
    </>
  );
}
