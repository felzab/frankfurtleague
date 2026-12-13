"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Button as AriaButton } from "react-aria-components/Button";

import { textOf } from "@/core/copy";

import { card, columnHead } from "./cardStyles";
import { EmptyState } from "./EmptyState";
import { useFieldFaults } from "./HeldForm";
import { Menu } from "./Menu";
import { MarkDisc, MarkFace, markLook, markRow, Pitch } from "./Pitch";
import { Select } from "./Select";
import { Tooltip } from "./Tooltip";
import { tv } from "./tv";
import { useDesktop } from "./useDesktop";

import type { Copy, Words } from "@/core/copy";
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

/** A free spot of `AufstellungValue.startelf`. */
const FREE = "";

/**
 * Three of `useEditor`'s values: the formation, the eleven spots by their `slot` with an empty id where a spot is free,
 * and the bench in one sorted order, since the editor compares arrays place by place and a pupil named and taken out
 * again must leave the draft as it was stored. The spots stand under „Ohne Formation“ too, so a switch back restores
 * the shape.
 */
export type AufstellungValue<Formation extends string = string> = {
  formation: Formation;
  startelf: ReadonlyArray<string>;
  bank: ReadonlyArray<string>;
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
  /** What a pupil the squad no longer holds is, said to a screen reader on the muted mark, which leaves and comes back nowhere. */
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
  /** The last circle of „Nicht aufgestellt“ where the row has no room for everyone. */
  more: (count: number) => Copy;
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
export type FormationChoice<Formation extends string> = { id: Formation; label: Copy; lines: PitchLines | null };

/** The club's last line-up: its formation, and each named starter on the spot he held. */
export type LastAufstellung<Formation extends string> = {
  formation: Formation;
  spieler: ReadonlyArray<{ id: string; slot: number | null }>;
};

/** Where a pupil stands in a line-up: on a spot, on the bench, or in neither. */
type Place = { in: "slot"; slot: number } | { in: "bank" } | { in: "rest" };

const placeOf = (value: AufstellungValue, id: string): Place => {
  const slot = value.startelf.indexOf(id);
  if (slot >= 0) return { in: "slot", slot };
  return value.bank.includes(id) ? { in: "bank" } : { in: "rest" };
};

const sameplace = (one: Place, other: Place) => one.in === other.in && (one.in !== "slot" || (other.in === "slot" && one.slot === other.slot));

const named = (value: AufstellungValue) => [...value.startelf.filter((id) => id !== FREE), ...value.bank];

/**
 * `pupil` to `to`, and whoever held `to` to where `pupil` stood: a pupil chosen for a held spot changes places with its
 * holder, so one taken from „Nicht aufgestellt“ sends the holder there, and nobody is ever placed twice or lost.
 */
function moved<Formation extends string>(
  value: AufstellungValue<Formation>,
  pupil: string,
  to: Place,
  holder: string | null,
): AufstellungValue<Formation> {
  const from = placeOf(value, pupil);
  const startelf = [...value.startelf];
  const bank = value.bank.filter((id) => id !== pupil && id !== holder);
  if (from.in === "slot") startelf[from.slot] = holder !== null && to.in !== "slot" ? holder : FREE;
  if (to.in === "slot") {
    if (holder !== null && from.in === "bank") bank.push(holder);
    if (holder !== null && from.in === "slot") startelf[from.slot] = holder;
    startelf[to.slot] = pupil;
  }
  if (to.in === "bank") {
    if (holder !== null && from.in === "bank") bank.push(holder);
    bank.push(pupil);
  }
  return { ...value, startelf, bank: bank.sort() };
}

/** `holder` out of the line-up, into „Nicht aufgestellt“. */
const removed = <Formation extends string>(value: AufstellungValue<Formation>, holder: string): AufstellungValue<Formation> => ({
  ...value,
  startelf: value.startelf.map((id) => (id === holder ? FREE : id)),
  bank: value.bank.filter((id) => id !== holder),
});

/** How many start: the spots `value` fills and the nameless entries that started, as the write counts them. */
export const aufstellungStarters = (value: AufstellungValue, nameless: ReadonlyArray<NamelessEntry>) =>
  value.startelf.filter((id) => id !== FREE).length + nameless.filter((entry) => entry.starts).length;

/**
 * How many pupils stand elsewhere in the draft than in the stored line-up, and the formation where it changed: the
 * changes an editor counts for it, where its changed fields are three at the most however many pupils moved.
 */
export function aufstellungMoves(stored: AufstellungValue, draft: AufstellungValue): number {
  const moves = [...new Set([...named(stored), ...named(draft)])].filter((id) => !sameplace(placeOf(stored, id), placeOf(draft, id)));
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
 * „Nicht aufgestellt“ as one row of overlapping circles, a display taking no press and hidden from a screen reader: the
 * card's count says how many, and every one of them is listed in a spot's list, where a row read in part would sound
 * whole.
 */
function Stack({ rest, more }: { rest: ReadonlyArray<AufstellungSpieler>; more: (count: number) => Copy }) {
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
          />
        ))}
        {rest.length > shown && <span className={s.more()}>{more(rest.length - shown)}</span>}
      </div>
    </div>
  );
}

type AufstellungProps<Formation extends string> = {
  /** The squad, and every pupil `value` names: a named one the squad no longer holds carries `gone`. */
  spieler: ReadonlyArray<AufstellungSpieler>;
  value: AufstellungValue<Formation>;
  /**
   * The stored entries naming nobody, which the club fielded: each stands read-only on its spot or the bench and counts
   * as the write counts it, and `value` never holds one, since every save keeps them as stored.
   */
  nameless: ReadonlyArray<NamelessEntry>;
  onChange: (value: AufstellungValue<Formation>) => void;
  /** The select's choices in its order, `value.formation` among them. */
  formations: ReadonlyArray<FormationChoice<Formation>>;
  /** Each line's name, the keeper's first, in the squad's position words, which a pupil's `position` matches. */
  lineNames: readonly [Words, Words, Words, Words];
  /** The club's last line-up, which the select's act takes over; `null` where the club has none. */
  last: LastAufstellung<Formation> | null;
  /** How many start at the most, which is also how many regular pupils leave no place for a nominee. */
  startersMax: number;
  words: AufstellungWords;
  /** The line-up as it stands, the editor's lock line saying why once: the marks stand and no press opens a list. */
  readOnly?: boolean;
  /** A named pupil's own box, by which the save refuses that pupil on the pupil's mark. */
  boxOf: (id: string) => string;
};

/**
 * A match's line-up as the pitch a formation draws, the bench and the squad's other pupils: a spot's list names a pupil
 * there, a nominee only while the regular pupils leave a gap.
 */
export function Aufstellung<Formation extends string>({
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
  boxOf,
}: AufstellungProps<Formation>) {
  const id = useId();
  const faults = useFieldFaults();
  const isDesktop = useDesktop();
  const isOpen = !readOnly;

  const byId = new Map(spieler.map((pupil) => [pupil.id, pupil]));
  const lines = formations.find((choice) => choice.id === value.formation)?.lines ?? null;
  const pupilsOf = (ids: Iterable<string>) => [...ids].flatMap((one) => byId.get(one) ?? []).sort(byNummer);
  const inLineUp = new Set(named(value));
  const rest = spieler.filter((pupil) => pupil.gone === undefined && !inLineUp.has(pupil.id)).sort(byNummer);
  const hasKader = spieler.some((pupil) => pupil.gone === undefined);
  const namelessAt = new Map(nameless.flatMap((entry) => (entry.starts && entry.slot !== null ? [[entry.slot, entry] as const] : [])));
  const namelessOnBank = nameless.filter((entry) => !entry.starts);
  const startCount = aufstellungStarters(value, nameless);
  const benchIds = value.bank;

  // The nominees' gap: an entry naming nobody holds no squad row, so nothing says it was nominated late, and the write
  // counts it regular.
  const fits = (next: AufstellungValue<Formation>) => {
    const pupils = named(next).map((one) => byId.get(one));
    const nominees = pupils.filter((pupil) => pupil?.nominee === true).length;
    return nominees <= Math.max(0, startersMax - (pupils.length - nominees + nameless.length));
  };

  const lineOf = (slot: number) => {
    let end = 0;
    return lines?.findIndex((size) => (end += size) > slot) ?? -1;
  };
  /** The pupils whose squad position is the spot's line first, then the rest, each part in shirt-number order. */
  const fitFirst = (pupils: ReadonlyArray<AufstellungSpieler>, slot: number | null) => {
    const line = slot === null ? undefined : lineNames[lineOf(slot)];
    if (line === undefined) return pupils;
    const fitting = (pupil: AufstellungSpieler) => pupil.position !== undefined && textOf(pupil.position) === textOf(line);
    return [...pupils.filter(fitting), ...pupils.filter((pupil) => !fitting(pupil))];
  };

  /** A pupil's entry in a list choosing for `to`, which `holder` holds; a nominee coming in past the gap is locked. */
  const entryOf = (pupil: AufstellungSpieler, to: Place, holder: string | null): MenuEntry => {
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
      onAction: () => onChange(next),
    };
  };

  /**
   * The list a spot, a bench mark or a „+“ opens: „Entfernen“ where it holds a pupil, then „Nicht aufgestellt“ and the
   * other part of the line-up; on a pitch's spot the other starters too, whose choice changes the two pupils' places.
   */
  const groupsFor = (to: Place, holder: string | null): Array<ReadonlyArray<MenuEntry> | MenuGroup> => {
    const slot = to.in === "slot" && lines !== null ? to.slot : null;
    const starters = { head: words.startelf, pupils: pupilsOf(value.startelf.filter((one) => one !== FREE && one !== holder)) };
    const parts = [
      { head: words.rest, pupils: rest },
      to.in === "bank" ? starters : { head: words.bank, pupils: pupilsOf(benchIds.filter((one) => one !== holder)) },
      ...(slot === null ? [] : [starters]),
    ];
    const remove: MenuEntry = { kind: "action", label: words.remove, onAction: () => holder !== null && onChange(removed(value, holder)) };
    return [
      ...(holder === null ? [] : [[remove]]),
      ...parts.flatMap(({ head, pupils }) =>
        pupils.length === 0 ? [] : [{ head, entries: fitFirst(pupils, slot).map((pupil) => entryOf(pupil, to, holder)) }],
      ),
    ];
  };

  const describedBy = (pupil: AufstellungSpieler) => `${id}-${pupil.id}`;
  /** What a mark's control is described by: the save's refusal of the pupil, or that the squad no longer holds them. */
  const noteOf = (pupil: AufstellungSpieler): Copy | undefined => faults?.[boxOf(pupil.id)] ?? pupil.gone;

  // On a phone the list rises as a sheet from the foot, so the pressed spot moves to the top of what the sheet leaves,
  // under the page's band, which the page's scroll padding keeps clear.
  const reveal = ({ target }: PressEvent) => {
    if (!isDesktop) target.scrollIntoView({ block: "start" });
  };

  /** A pupil's mark: a press opens the list changing them, or, read-only, the mark alone. */
  const markOf = (pupil: AufstellungSpieler, to: Place, ground: "pitch" | "card") => {
    const note = noteOf(pupil);
    const refused = faults?.[boxOf(pupil.id)] !== undefined;
    const face = (
      <MarkFace
        kind="pupil"
        ground={ground}
        nummer={pupil.nummer}
        name={pupil.short}
        spoken={pupil.name}
        {...(pupil.mark === undefined ? {} : { mark: pupil.mark })}
        refused={refused}
      />
    );
    const look = { ground, muted: pupil.gone !== undefined };
    if (!isOpen) return <span className={markLook(look)}>{face}</span>;
    return (
      <>
        <Menu
          label={words.lineUp}
          trigger={
            <AriaButton
              data-kit-focus="ring"
              aria-describedby={note === undefined ? undefined : describedBy(pupil)}
              onPress={reveal}
              className={markLook({ ...look, pressable: true })}>
              {face}
            </AriaButton>
          }
          groups={groupsFor(to, pupil.id)}
          placement="below"
          align="center"
        />
        {note !== undefined && (
          <span
            id={describedBy(pupil)}
            hidden>
            {note}
          </span>
        )}
      </>
    );
  };

  /**
   * A spot or a place nobody holds: a „+“ opening the list, or, read-only or with nobody left to name, an empty circle,
   * which the bench leaves out.
   */
  const freeOf = (to: Place, ground: "pitch" | "card") => {
    const groups = groupsFor(to, null);
    if (!isOpen || groups.length === 0) {
      if (to.in === "bank") return null;
      return (
        <span
          aria-hidden
          className={markLook({ ground })}>
          <MarkFace
            kind="free"
            ground={ground}
          />
        </span>
      );
    }
    return (
      <Menu
        label={words.lineUp}
        trigger={
          <Tooltip label={words.lineUp}>
            <AriaButton
              data-kit-focus="ring"
              aria-label={words.lineUp}
              onPress={reveal}
              className={markLook({ ground, pressable: true })}>
              <MarkFace
                kind="free"
                ground={ground}
              />
            </AriaButton>
          </Tooltip>
        }
        groups={groups}
        placement="below"
        align="center"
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
    const holder = value.startelf[slot] ?? FREE;
    const pupil = byId.get(holder);
    if (pupil !== undefined) return markOf(pupil, { in: "slot", slot }, ground);
    return namelessAt.has(slot) ? namelessMark(ground) : freeOf({ in: "slot", slot }, ground);
  };

  /** The first spot neither a pupil nor an entry naming nobody holds. */
  const firstFree = value.startelf.findIndex((one, slot) => one === FREE && !namelessAt.has(slot));

  // The last line-up's starters on their spots, in its formation, the bench as it stands: a pupil the squad no longer
  // holds or the bench holds leaves his spot free, and so does a nominee the gap has no room for, judged as a spot's
  // list judges him.
  const adopt = (taken: LastAufstellung<Formation>) => {
    const held = new Set(namelessAt.keys());
    const kept = taken.spieler.filter((entry) => byId.get(entry.id)?.gone === undefined && byId.has(entry.id) && !benchIds.includes(entry.id));
    const spots: Array<{ id: string; slot: number }> = [];
    for (const entry of kept) {
      if (entry.slot !== null && !held.has(entry.slot)) {
        held.add(entry.slot);
        spots.push({ id: entry.id, slot: entry.slot });
      }
    }
    for (const entry of kept.filter((one) => one.slot === null)) {
      const slot = Array.from({ length: startersMax }, (_, index) => index).find((index) => !held.has(index));
      if (slot === undefined) break;
      held.add(slot);
      spots.push({ id: entry.id, slot });
    }
    const regularFirst = [...spots].sort(
      (one, other) => Number(byId.get(one.id)?.nominee === true) - Number(byId.get(other.id)?.nominee === true),
    );
    let next: AufstellungValue<Formation> = {
      formation: taken.formation,
      startelf: Array.from({ length: startersMax }, () => FREE),
      bank: benchIds,
    };
    for (const { id: pupil, slot } of regularFirst) {
      const tried = { ...next, startelf: next.startelf.map((one, index) => (index === slot ? pupil : one)) };
      if (byId.get(pupil)?.nominee !== true || fits(tried)) next = tried;
    }
    onChange(next);
  };

  const s = aufstellung();
  const startelfRow = markRow();
  const benchRow = markRow({ beside: true });
  const namedCount = named(value).length + nameless.length;
  const benchPlus = freeOf({ in: "bank" }, "card");

  const pitchOrRow =
    lines === null ? (
      <>
        <h3 className={s.subhead()}>
          <span>{words.startelf}</span>
          <span className="font-numeric">{startCount}</span>
        </h3>
        <div className={startelfRow.root()}>
          {value.startelf.flatMap((holder, slot) =>
            holder === FREE && !namelessAt.has(slot)
              ? []
              : [
                  <div
                    key={slot}
                    className={startelfRow.cell()}>
                    {spotOf(slot, "card")}
                  </div>,
                ],
          )}
          {isOpen && firstFree >= 0 && <div className={startelfRow.cell()}>{freeOf({ in: "slot", slot: firstFree }, "card")}</div>}
        </div>
      </>
    ) : (
      <Pitch
        lines={lines}
        lineNames={lineNames}
        spots={value.startelf.map((_, slot) => spotOf(slot, "pitch"))}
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
          {!isOpen && namedCount === 0 ? (
            <EmptyState {...words.none} />
          ) : (
            <>
              <div className={s.field()}>
                <Select
                  label={words.formation}
                  options={formations.map((choice) => ({ id: choice.id, label: choice.label }))}
                  value={value.formation}
                  onChange={(chosen) => {
                    const formation = formations.find((choice) => choice.id === chosen)?.id;
                    if (formation !== undefined) onChange({ ...value, formation });
                  }}
                  isLocked={!isOpen}
                  {...(isOpen && last !== null ? { act: { label: words.last, onAction: () => adopt(last) } } : {})}
                />
              </div>
              <div className={s.parts()}>
                <div>{pitchOrRow}</div>
                <div className={s.side()}>
                  <h3 className={aufstellung({ parted: lines === null }).subhead()}>
                    <span>{words.bank}</span>
                    <span className="font-numeric">{benchIds.length + namelessOnBank.length}</span>
                  </h3>
                  <div className={benchRow.root()}>
                    {pupilsOf(benchIds).map((pupil) => (
                      <div
                        key={pupil.id}
                        className={benchRow.cell()}>
                        {markOf(pupil, { in: "bank" }, "card")}
                      </div>
                    ))}
                    {namelessOnBank.map((_, place) => (
                      <div
                        key={`nameless-${String(place)}`}
                        className={benchRow.cell()}>
                        {namelessMark("card")}
                      </div>
                    ))}
                    {benchPlus !== null && <div className={benchRow.cell()}>{benchPlus}</div>}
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
            <Stack
              rest={rest}
              more={words.more}
            />
          </div>
        )}
      </section>
    </>
  );
}
