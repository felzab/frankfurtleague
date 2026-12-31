"use client";

import { useContext, useId } from "react";

import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { formatNumber } from "@/core/format";

import { smallCaps } from "./cardStyles";
import { LockMark, RequiredMark, useFieldLock } from "./FieldParts";
import { fieldFrame } from "./fieldStyles";
import { FormClosed } from "./formClosed";
import { useBoxRule } from "./HeldForm";
import { TeamPlaque } from "./TeamPlaque";
import { TextField } from "./TextField";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { Plaque } from "./TeamPlaque";

/** One side of the score: its club's name, which names its row, and its plaque where the club's Kürzel is known. */
export type ScoreSide = { name: Words; plaque: Plaque | null };

/** What the figures typed so far decide, in the tone a match's outcome takes elsewhere: a win's, or a draw's. */
export type ScoreOutcome = { text: Copy; tone: "sieg" | "unentschieden" };

/** One column of figures, a field per side, home first. */
type ScoreColumn = {
  /** Names the column's fields, and heads the column unless `head` does. */
  label: Words;
  /** The column's head, where the label is too long to stand over a two-digit field. */
  head?: Copy;
  /** The two fields' names, as the form posts them. */
  names: readonly [string, string];
  values: readonly [string, string];
  onChange: (side: 0 | 1, value: string) => void;
  /** Held fixed by its record: both fields read-only and marked with the lock. */
  isLocked?: boolean;
};

/**
 * The goals as figures nobody types, home first, counted from what the form lists elsewhere, as a match report counts
 * its goals rows: shown where the column's fields would stand, beside a shoot-out's fields.
 */
type CountedColumn = { label: Words; head?: never; counted: readonly [number, number] };

const scoreRows = tv({
  slots: {
    // The section's own spacing above it, as every field of the box has.
    root: "grid w-full gap-x-3",
    // Each row shares the block's columns, so the heads stand over their fields whatever a name's length. Its fields'
    // roots dissolve into it, so a field's frame takes the first line and its message line the second.
    row: "col-span-full grid grid-cols-subgrid gap-y-1 py-1",
    head: smallCaps({ class: "text-center" }),
    side: "@container col-start-1 row-start-1 flex h-8 min-w-0 items-center gap-2 pointer-coarse:h-10",
    // The club's name and its goal fields' lock mark as one part of the side, so the side's gap stands before the name and
    // the mark stands at its own distance after it, as after a field's label.
    named: "flex min-w-0 items-baseline",
    name: "truncate text-sm font-medium",
    // A line of the name's size holding the mark, so its baseline offset puts its ink on the name's baseline, as beside a
    // label: a flex item takes no `vertical-align`.
    lock: "text-sm",
    field: "contents [&_[data-kit-message]]:row-start-2 [&_[data-kit-message]]:text-end [&_input]:row-start-1 [&>*]:contents",
    // A counted figure in a field's place and at a two-figure short field's width and inset, so it stands where a typed
    // one would, in the bold a score takes.
    figure: `col-start-2 row-start-1 flex items-center justify-center font-numeric text-base font-bold ${fieldFrame.variants.width.short} ${fieldFrame.variants.holds[2]} ${fieldFrame.variants.inset.full}`,
    line: "col-span-full row-start-4 text-sm font-medium",
  },
  variants: {
    // The hues the Timeline marks a result in, a decided match `success` and a draw `warn`; a consequence takes a
    // field's consequence hue, which is `warn` too.
    tone: {
      success: { line: "text-success" },
      warn: { line: "text-warn" },
      none: {},
    },
    columns: {
      // No head stands over the counted figure alone, so it ends at the fields' edge.
      1: { root: "grid-cols-[minmax(0,1fr)_auto]", figure: "justify-end pe-0" },
      2: { root: "grid-cols-[minmax(0,1fr)_auto_auto]" },
    },
    // Under enlarged text the plaque alone names a club its row leaves no room to write out.
    plaques: { true: { name: "@max-[5rem]:hidden" } },
    place: {
      head: { row: "row-start-1" },
      0: { row: "row-start-2" },
      1: { row: "row-start-3" },
    },
    // Each message line ends under its own field and takes the track before it, since a short field is narrower than
    // „Pflichtfeld“; the two lines of one row overlap only where both hold a message.
    column: {
      tore: {
        head: "col-start-2",
        field: "[&_[data-kit-message]]:col-span-2 [&_[data-kit-message]]:col-start-1 [&_input]:col-start-2",
      },
      elfmeterschiessen: {
        head: "col-start-3",
        field: "[&_[data-kit-message]]:col-span-2 [&_[data-kit-message]]:col-start-2 [&_input]:col-start-3",
      },
    },
  },
});

const HUE = { sieg: "success", unentschieden: "warn" } as const;

const SIDES = [0, 1] as const;

/**
 * A match's score as rows, each side's row a group named by its club, so a field is heard as its column on its club's
 * row.
 */
export function ScoreRows({
  sides,
  tore,
  elfmeterschiessen,
  consequence,
  outcome,
}: {
  /** The two clubs, home first. */
  sides: readonly [ScoreSide, ScoreSide];
  tore: ScoreColumn | CountedColumn;
  /** The shoot-out's column, on a level score whose match takes one. */
  elfmeterschiessen: ScoreColumn | null;
  /** What the score's present value sets off beyond it, in the warn colour of a field's consequence. */
  consequence?: Copy;
  /** What the figures decide, once the figures it reads are typed. */
  outcome: ScoreOutcome | null;
}) {
  const id = useId();
  // A closed form changes nothing, so nothing is set off there.
  const shown = useContext(FormClosed) ? undefined : consequence;
  // The winner stays beside what the score sets off, since it is the one check against figures typed the wrong way round.
  const said = outcome === null ? shown : COPY.shared.line([outcome.text, shown ?? null]);
  const tone = shown !== undefined ? "warn" : outcome === null ? "none" : HUE[outcome.tone];
  // A plaque on both sides or on neither, so the two names start at one edge.
  const plaques = sides[0].plaque !== null && sides[1].plaque !== null;
  const slots = scoreRows({ tone, columns: elfmeterschiessen === null ? 1 : 2, plaques });
  const lineId = `${id}-line`;
  // The shoot-out's column is marked at its head; the goals' column often has none, so each goal field is marked after
  // the club naming its row.
  const elfmeterschiessenLock = useFieldLock(elfmeterschiessen?.isLocked ?? false);
  const toreLock = useFieldLock(!("counted" in tore) && tore.isLocked === true);
  // The column's head marks what its two fields ask, which their form holds them to alike.
  const elfmeterschiessenRule = useBoxRule(elfmeterschiessen?.names[0]);
  const columnHead = (shown: ScoreColumn) => (
    <span className={slots.head({ column: "elfmeterschiessen" })}>
      {shown.head ?? textOf(shown.label)}
      {elfmeterschiessenLock.isMarked ? <LockMark /> : <RequiredMark isRequired={elfmeterschiessenRule.required === true} />}
    </span>
  );
  const counted = (side: 0 | 1, { label, counted: figures }: CountedColumn) => (
    <span
      key="counted"
      className={slots.figure()}>
      {/* Heard as the column it stands in, as a typed field's hidden label is: each a flex item, so the two are two words. */}
      <span className="sr-only">{textOf(label)}</span>
      <span>{formatNumber(figures[side])}</span>
    </span>
  );
  const field = (side: 0 | 1, column: "tore" | "elfmeterschiessen", { label, names, values, onChange, isLocked }: ScoreColumn) => (
    <div
      // Keyed by what it posts, so a column opening beside it leaves a field and its focus where they are.
      key={names[side]}
      className={slots.field({ column })}>
      <TextField
        label={label}
        labelHidden
        name={names[side]}
        holds={2}
        kind="digits"
        isLocked={isLocked}
        value={values[side]}
        onChange={(value) => onChange(side, value)}
      />
    </div>
  );
  return (
    <div className={slots.root()}>
      {/* Both columns are headed once a shoot-out's stands beside the goals', so its figure is never read as a goal; the
          goals alone need no head, their fields named by their hidden label. */}
      {elfmeterschiessen !== null && (
        <div className={slots.row({ place: "head" })}>
          <span className={slots.head({ column: "tore" })}>{textOf(tore.label)}</span>
          {columnHead(elfmeterschiessen)}
        </div>
      )}
      {SIDES.map((side) => (
        <div
          key={side}
          role="group"
          aria-labelledby={`${id}-${side}`}
          aria-describedby={said === undefined ? undefined : lineId}
          className={slots.row({ place: side })}>
          <span className={slots.side()}>
            {plaques && sides[side].plaque !== null && <TeamPlaque plaque={sides[side].plaque} />}
            <span className={slots.named()}>
              <span
                id={`${id}-${side}`}
                className={slots.name()}>
                {textOf(sides[side].name)}
              </span>
              {toreLock.isMarked && (
                <span className={slots.lock()}>
                  <LockMark />
                </span>
              )}
            </span>
          </span>
          {"counted" in tore ? counted(side, tore) : field(side, "tore", tore)}
          {elfmeterschiessen !== null && field(side, "elfmeterschiessen", elfmeterschiessen)}
        </div>
      ))}
      {said !== undefined && (
        <p
          id={lineId}
          className={slots.line()}>
          {said}
        </p>
      )}
    </div>
  );
}
