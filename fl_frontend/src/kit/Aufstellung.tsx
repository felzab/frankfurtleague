"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Button as AriaButton } from "react-aria-components/Button";

import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { FLAufstellungFormation } from "@/core/generated/client/types";

import { card, columnHead } from "./cardStyles";
import { EmptyState } from "./EmptyState";
import { FREE } from "./freeSpot";
import { useFieldFaults } from "./HeldForm";
import { Menu } from "./Menu";
import { FreeFace, LINE_NAMES, linesOf, MarkDisc, MarkFace, markLook, MarkRow, Pitch } from "./Pitch";
import { Select } from "./Select";
import { NOMINEE_CHIP } from "./stateChips";
import { Tooltip } from "./Tooltip";
import { tv } from "./tv";
import { useDesktop } from "./useDesktop";

import type { Copy, Words } from "@/core/copy";
import type { PressEvent } from "react-aria-components/Button";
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
    stack: "flex items-center overflow-hidden p-4",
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
  /**
   * Registered after the season began, which a chip says in a spot's list: named only while fewer regular pupils than
   * `startersMax` are, and no more of them than that gap leaves.
   */
  nominee?: boolean;
  /** What a pupil the squad no longer holds is, the reason his mark warns with; once taken out, no list offers him again. */
  gone?: Copy;
};

/** The words the caller's season decides, or the server's catalogue alone holds. */
export type AufstellungWords = {
  /** The line-up's card. */
  picked: Copy;
  /** In the line-up's place while it names nobody and nobody may change it. */
  none: EmptyStateProps;
  /** In the other card's place where the team has no squad. */
  noKader: EmptyStateProps;
};

/** An entry of the stored line-up naming nobody, a pupil erased after the match was played: whether they started, and their spot. */
export type NamelessEntry = { starts: boolean; slot: number | null };

/** Every formation the backend serves, in its order, the choice of none last. */
const FORMATIONS = Object.values(FLAufstellungFormation);

/** Where a pupil stands in a line-up: on a spot, by its `slot`, or on the bench. */
type Place = number | "bench";

/** The pupil's place, `null` where `value` names him nowhere. */
const placeOf = (value: AufstellungValue, id: string): Place | null => {
  const slot = value.spots.indexOf(id);
  return slot >= 0 ? slot : value.bench.includes(id) ? "bench" : null;
};

const named = (value: AufstellungValue) => [...value.spots.filter((id) => id !== FREE), ...value.bench];

/**
 * `pupil` to `to`, or out of the line-up where it is `null`: he and whoever holds `to` change places, so one taken from
 * „Nicht aufgestellt“ sends the holder there, and nobody is ever placed twice or lost.
 */
function moved(value: AufstellungValue, pupil: string, to: Place | null, holder: string | null): AufstellungValue {
  const swapped = (id: string) => (id === pupil ? (holder ?? FREE) : id === holder ? pupil : id);
  const spots = value.spots.map(swapped);
  const bench = value.bench.map(swapped);
  if (holder === null && to === "bench") bench.push(pupil);
  if (holder === null && typeof to === "number") spots[to] = pupil;
  return { ...value, spots, bench: bench.filter((id) => id !== FREE).sort() };
}

/** How many start: the spots `value` fills and the nameless entries that started, as the write counts them. */
export const aufstellungStarters = (value: AufstellungValue, nameless: ReadonlyArray<NamelessEntry>) =>
  value.spots.filter((id) => id !== FREE).length + nameless.filter((entry) => entry.starts).length;

/**
 * How many pupils stand elsewhere in the draft than in the stored line-up, and the formation where it changed: the
 * changes an editor counts for it, where its changed fields are three at the most however many pupils moved.
 */
export function aufstellungMoves(stored: AufstellungValue, draft: AufstellungValue): number {
  const moves = [...new Set([...named(stored), ...named(draft)])].filter((id) => placeOf(stored, id) !== placeOf(draft, id));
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
    const observer = new ResizeObserver(
      ([entry]) => entry !== undefined && setHolds(Math.max(2, Math.floor((entry.contentRect.width - CIRCLE) / STEP) + 1)),
    );
    if (row.current !== null) observer.observe(row.current);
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
      ref={row}
      aria-hidden
      className={s.stack()}>
      {rest.slice(0, shown).map((pupil) => (
        <MarkDisc
          key={pupil.id}
          nummer={pupil.nummer}
          name={pupil.name}
        />
      ))}
      {rest.length > shown && <span className={s.more()}>{COPY.aufstellung.more(rest.length - shown)}</span>}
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
  /** The club's last line-up, which the select's act takes over; `null` where the club has none. */
  last: AufstellungValue | null;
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
  // The draft as the last formation drawing lines was left, whose spots a step back to it seats again.
  const [kept, setKept] = useState<AufstellungValue | null>(null);

  // How many adds left a „+“ standing: counted off every key, so the „+“ keeps its own as the row before it grows.
  const [added, setAdded] = useState(0);
  /** A row's control by its place among the row's controls, so a removal or a swap leaves the next pupil's or the „+“ there. */
  const controlKey = (place: number) => `control-${String(place - added)}`;

  const byId = new Map(spieler.map((pupil) => [pupil.id, pupil]));
  const lines = linesOf(value.formation);
  const pupilsOf = (ids: Iterable<string>) => [...ids].flatMap((one) => byId.get(one) ?? []).sort(byNummer);
  const inLineUp = new Set(named(value));
  const rest = spieler.filter((pupil) => pupil.gone === undefined && !inLineUp.has(pupil.id)).sort(byNummer);
  const hasKader = spieler.some((pupil) => pupil.gone === undefined);
  const namelessAt = new Set(nameless.map((entry) => entry.slot));
  const namelessOnBench = nameless.filter((entry) => !entry.starts);
  /** The first spot neither a pupil nor an entry naming nobody holds, of those `takes` admits, -1 where none is left. */
  const firstFreeIn = (spots: ReadonlyArray<string>, takes: (slot: number) => boolean = () => true) =>
    spots.findIndex((one, slot) => one === FREE && !namelessAt.has(slot) && takes(slot));
  /** `pupil` on the first free spot of `spots` that `takes` admits, or on none. */
  const seat = (spots: string[], pupil: string, takes?: (slot: number) => boolean) => {
    const slot = firstFreeIn(spots, takes);
    if (slot >= 0) spots[slot] = pupil;
  };

  // Nominees fill the gap the regular pupils leave below `startersMax`, so a line-up naming one holds no more than that,
  // an entry naming nobody counted as the write counts it.
  const fits = (next: AufstellungValue) => {
    const ids = named(next);
    return ids.length + nameless.length <= startersMax || !ids.some((one) => byId.get(one)?.nominee);
  };

  /** The name of the line `drawn` puts the spot on, `undefined` where it draws none. */
  const lineNameOf = (slot: number, drawn: PitchLines | null = lines) => {
    let end = 0;
    return LINE_NAMES[drawn?.findIndex((size) => (end += size) > slot) ?? -1];
  };
  /** Whether the pupil's squad position is the line's name. */
  const playsOn = (pupil: AufstellungSpieler, line: Words | undefined) =>
    line !== undefined && pupil.position !== undefined && textOf(pupil.position) === textOf(line);
  /**
   * The starters seated on the spots of `drawn`: each on the spot `back` gives him, each line's free spots then take its
   * position's starters by shirt number, and the rest fill the spots left.
   */
  const seated = (drawn: PitchLines, back: ReadonlyArray<string>) => {
    const spots = back.map((one) => (value.spots.includes(one) ? one : FREE));
    const standing = () => pupilsOf(value.spots.filter((one) => !spots.includes(one)));
    for (const pupil of standing()) seat(spots, pupil.id, (slot) => playsOn(pupil, lineNameOf(slot, drawn)));
    for (const pupil of standing()) seat(spots, pupil.id);
    return spots;
  };
  /**
   * The select's choice: a formation drawing lines seats the starters by position, since a spot's number is another line
   * in another formation, and the one left last takes each starter back to his spot; one drawing none keeps their order.
   */
  const chooseFormation = (chosen: string | null) => {
    const formation = FORMATIONS.find((one) => one === chosen);
    if (formation === undefined || formation === value.formation) return;
    if (lines !== null) setKept(value);
    const drawn = linesOf(formation);
    const back = kept?.formation === formation ? kept.spots : value.spots.map(() => FREE);
    onChange({ ...value, formation, spots: drawn === null ? value.spots : seated(drawn, back) });
  };

  /** A pupil's entry in a list choosing for `to`, which `holder` holds; a nominee coming in past the gap is locked. */
  const entryOf = (pupil: AufstellungSpieler, to: Place, holder: string | null): Extract<MenuEntry, { kind: "record" }> => {
    const next = moved(value, pupil.id, to, holder);
    const comesIn = pupil.nominee === true && placeOf(value, pupil.id) === null;
    return {
      kind: "record",
      id: pupil.id,
      label: pupil.name,
      figure: pupil.nummer,
      mark: pupil.mark,
      chip: pupil.nominee === true ? NOMINEE_CHIP : undefined,
      end: pupil.position,
      locked: comesIn && !fits(next) ? COPY.aufstellung.nomineeLocked(startersMax) : undefined,
      onAction: () => {
        if (holder === null && (to === "bench" || firstFreeIn(next.spots) >= 0)) setAdded(added + 1);
        onChange(next);
      },
    };
  };

  /**
   * The list a spot, a bench mark or a „+“ opens: „Entfernen“ where it holds a pupil, after the pupil's own entry with
   * the reason where he has an issue, then the others by where they stand, those of the spot's line first in each group.
   */
  const groupsFor = (to: Place, holder: AufstellungSpieler | undefined): Array<ReadonlyArray<MenuEntry> | MenuGroup> => {
    const issue = holder && issueOf(holder);
    const own: MenuEntry[][] = holder
      ? [
          [
            ...(issue === undefined ? [] : [{ ...entryOf(holder, to, holder.id), locked: issue }]),
            { kind: "action", label: COPY.shared.verb.remove, onAction: () => onChange(moved(value, holder.id, null, null)) },
          ],
        ]
      : [];
    const line = to === "bench" ? undefined : lineNameOf(to);
    const others = [
      { head: COPY.aufstellung.rest, pupils: rest },
      { head: COPY.shared.bank, pupils: to === "bench" ? [] : pupilsOf(value.bench) },
      // Without a formation no list changes two starters' places, which nobody sees.
      { head: COPY.shared.startelf, pupils: to !== "bench" && lines === null ? [] : pupilsOf(value.spots) },
    ].flatMap(({ head, pupils }) => {
      const offered = pupils
        .filter((pupil) => pupil !== holder)
        .sort((one, other) => Number(playsOn(other, line)) - Number(playsOn(one, line)));
      return offered.length === 0 ? [] : [{ head, entries: offered.map((pupil) => entryOf(pupil, to, holder?.id ?? null)) }];
    });
    return [...own, ...others];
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
    if (pupil.nominee === true && !fits(value)) return COPY.aufstellung.nomineeLocked(startersMax);
    return pastLock ? undefined : pupil.gone;
  };

  // On a phone the list rises as a sheet over at most 70 % of the screen (`SheetFrame`'s `belowTrigger`), so the
  // pressed spot moves to the middle of the 30 % it leaves above.
  const reveal = ({ target }: PressEvent) => {
    if (isDesktop) return;
    const { top, height } = target.getBoundingClientRect();
    window.scrollBy({ top: top + height / 2 - window.innerHeight * 0.15, behavior: "instant" });
  };

  const groundOf = (to: Place) => (to === "bench" || lines === null ? "card" : "pitch");
  /**
   * A spot, a bench mark or a „+“, held by `pupil` or by nobody, one control either way, so the button a list closes on
   * stays mounted for React Aria to hand the focus back to, a row's keyed by its place among the row's controls.
   */
  const controlOf = (to: Place, pupil?: AufstellungSpieler) => {
    const ground = groundOf(to);
    const issue = pupil === undefined ? undefined : issueOf(pupil);
    const face =
      pupil === undefined ? (
        <FreeFace ground={ground} />
      ) : (
        <MarkFace
          ground={ground}
          nummer={pupil.nummer}
          name={pupil.short}
          spoken={pupil.name}
          mark={pupil.mark}
          issue={issue && { id: describedBy(pupil), reason: issue }}
        />
      );
    const groups = groupsFor(to, pupil);
    // Read-only, or a „+“ with nobody left to name: the mark alone, a free one an empty circle the bench leaves out.
    if (readOnly || groups.length === 0) {
      if (pupil === undefined && to === "bench") return null;
      return (
        <span
          aria-hidden={pupil === undefined}
          className={markLook({ ground })}>
          {face}
        </span>
      );
    }
    return (
      <Menu
        label={COPY.shared.verb.lineUp}
        trigger={
          <Tooltip
            label={COPY.shared.verb.lineUp}
            isDisabled={pupil !== undefined}>
            <AriaButton
              data-kit-focus="ring"
              aria-label={pupil === undefined ? COPY.shared.verb.lineUp : undefined}
              aria-describedby={issue === undefined || pupil === undefined ? undefined : describedBy(pupil)}
              onPress={reveal}
              className={markLook({ ground, pressable: true })}>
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

  const namelessMark = (to: Place) => (
    <span className={markLook({ ground: groundOf(to) })}>
      <MarkFace
        ground={groundOf(to)}
        nummer={null}
        name={COPY.shared.anonymous}
        spoken={COPY.shared.anonymous}
      />
    </span>
  );

  /** What stands on a spot: its pupil, an entry naming nobody, or nobody. */
  const spotOf = (slot: number) => (namelessAt.has(slot) ? namelessMark(slot) : controlOf(slot, byId.get(value.spots[slot] ?? FREE)));

  // The last line-up in place of the draft, leaving out a nominee the gap has no room for.
  const adopt = (taken: AufstellungValue) => {
    const spots = taken.spots.map((one, slot) => (namelessAt.has(slot) ? FREE : one));
    // A starter whose spot a nameless one holds takes a free spot.
    for (const one of taken.spots) if (one !== FREE && !spots.includes(one)) seat(spots, one);
    let next: AufstellungValue = { ...taken, spots };
    for (const pupil of [...pupilsOf(taken.spots), ...pupilsOf(taken.bench)].reverse())
      if (pupil.nominee === true && !fits(next)) next = moved(next, pupil.id, null, null);
    setKept(null);
    onChange(next);
  };

  const s = aufstellung();
  const namedCount = named(value).length + nameless.length;
  const firstFree = firstFreeIn(value.spots);
  const benchPlus = controlOf("bench");
  const benchPupils = pupilsOf(value.bench);
  // The row's spots a pupil or a nameless entry holds, in spot order, and the pupils' among them.
  const rowSlots = value.spots.flatMap((holder, slot) => (byId.has(holder) || namelessAt.has(slot) ? [slot] : []));
  const rowControls = rowSlots.filter((slot) => byId.has(value.spots[slot] ?? FREE));

  const pitchOrRow =
    lines === null ? (
      <>
        <h3 className={s.subhead()}>
          <span>{COPY.shared.startelf}</span>
          <span className="font-numeric">{aufstellungStarters(value, nameless)}</span>
        </h3>
        <MarkRow
          marks={[
            ...rowSlots.map(
              (slot) =>
                [rowControls.includes(slot) ? controlKey(rowControls.indexOf(slot)) : `nameless-${String(slot)}`, spotOf(slot)] as const,
            ),
            ...(!readOnly && firstFree >= 0 ? [[controlKey(rowControls.length), controlOf(firstFree)] as const] : []),
          ]}
        />
      </>
    ) : (
      <Pitch
        lines={lines}
        spots={value.spots.map((_, slot) => spotOf(slot))}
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
                  label={COPY.aufstellung.formation}
                  options={FORMATIONS.map((id) => ({ id, label: COPY.aufstellung.formations[id] }))}
                  value={value.formation}
                  onChange={chooseFormation}
                  isLocked={readOnly}
                  act={
                    last === null ? undefined : { label: COPY.shared.withObject(COPY.aufstellung.last, "adopt"), onAction: () => adopt(last) }
                  }
                />
              </div>
              <div className={s.parts()}>
                <div>{pitchOrRow}</div>
                <div className={s.side()}>
                  <h3 className={aufstellung({ parted: lines === null }).subhead()}>
                    <span>{COPY.shared.bank}</span>
                    <span className="font-numeric">{value.bench.length + namelessOnBench.length}</span>
                  </h3>
                  <MarkRow
                    beside
                    marks={[
                      ...benchPupils.map((pupil, place) => [controlKey(place), controlOf("bench", pupil)] as const),
                      ...namelessOnBench.map((_, place) => [`nameless-${String(place)}`, namelessMark("bench")] as const),
                      ...(benchPlus === null ? [] : [[controlKey(benchPupils.length), benchPlus] as const]),
                    ]}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </section>
      <section className={s.card()}>
        <div className={s.band()}>
          <h2 className={s.title()}>{COPY.aufstellung.rest}</h2>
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
