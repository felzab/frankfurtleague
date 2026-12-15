import { textOf } from "@/core/copy";
import { formatNumber } from "@/core/format";
import { FLAufstellungFormation, FLSpielerPosition } from "@/core/generated/client/types";

import { hoverLook } from "./hoverStyles";
import { Icon } from "./Icon";
import { initials } from "./initials";
import { Picture } from "./Picture";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { ReactNode } from "react";
import type { RolleMarkProps } from "./RolleMark";

/** A formation's lines, the keeper's first, then each outfield line from the back, by how many spots each holds. */
export type PitchLines = readonly [number, number, number, number];

/** A formation's lines on the pitch from its name, the keeper's first: „4-4-2“ is four, four and two before him. */
export function linesOf(formation: FLAufstellungFormation): PitchLines | null {
  if (formation === FLAufstellungFormation.ohne) return null;
  // Three lines by type, so a served formation of four, such as „4-2-3-1“, fails the type check rather than drop one.
  const drawn: `${number}-${number}-${number}` = formation;
  const [defence = 0, midfield = 0, attack = 0] = drawn.split("-").map(Number);
  return [1, defence, midfield, attack];
}

/**
 * The pitch's lines by the squad's positions, which a pupil's own `position` matches: every formation holds three
 * outfield lines, so the keeper's is „Tor“, and the others from the back „Abwehr“, „Mittelfeld“ and „Angriff“.
 */
export const LINE_NAMES = [
  { record: FLSpielerPosition.Tor },
  { record: FLSpielerPosition.Abwehr },
  { record: FLSpielerPosition.Mittelfeld },
  { record: FLSpielerPosition.Angriff },
] as const;

const pitch = tv({
  slots: {
    // The pitch's green in either theme, a focus ring on it in the words' white, as on the brand band.
    ground: "bg-brand-solid py-3 [--focus-ring:var(--on-brand)]",
    // As wide as a card's column, the lined field 27 rem of it at the most.
    frame: "mx-auto max-w-card px-2",
    // Law 1's 105 m by 68 m, upright, the club's own goal at the foot.
    turf: "relative aspect-[68/105]",
    lines: "pointer-events-none absolute inset-0 size-full overflow-visible fill-none stroke-on-brand/30",
    dot: "fill-on-brand/30 stroke-none",
    // A line's circles stand on its place, the names under them; a touch wider than the field, so five fit a phone.
    line: "absolute -inset-x-1 -mt-8 flex items-start justify-evenly",
    cell: "flex w-1/5 min-w-0 justify-center",
  },
  variants: {
    // Each line's place on the length from the far goal line: the attack just outside the far penalty area, the
    // midfield just over the halfway line, the defence ahead of its own penalty arc, the keeper on his penalty mark.
    line: {
      keeper: { line: "top-[calc(94.76%-2rem)]" },
      defence: { line: "top-[68%]" },
      midfield: { line: "top-[42%]" },
      attack: { line: "top-[calc(15.7%+2.25rem)]" },
    },
    // A read-only line of four or fewer gives each name a quarter of the width, since no list opens to say it whole.
    quarter: { true: { cell: "w-1/4" } },
  },
});

/** Law 1's markings at scale, in metres: both penalty and goal areas, the marks, the circle, the arcs, the corners. */
function FieldLines() {
  const s = pitch();
  // Each line one pixel and a half wide at any size of the field.
  const line = { vectorEffect: "non-scaling-stroke", strokeWidth: 1.5 } as const;
  return (
    <svg
      aria-hidden
      viewBox="0 0 68 105"
      preserveAspectRatio="none"
      className={s.lines()}>
      <rect
        {...line}
        width="68"
        height="105"
      />
      <path
        {...line}
        d="M0 52.5H68"
      />
      <circle
        {...line}
        cx="34"
        cy="52.5"
        r="9.15"
      />
      <path
        {...line}
        d="M13.84 0V16.5H54.16V0M24.84 0V5.5H43.16V0M26.688 16.5A9.15 9.15 0 0 0 41.312 16.5M30.34 0V-1.5H37.66V0"
      />
      <path
        {...line}
        d="M13.84 105V88.5H54.16V105M24.84 105V99.5H43.16V105M26.688 88.5A9.15 9.15 0 0 1 41.312 88.5M30.34 105V106.5H37.66V105"
      />
      <path
        {...line}
        d="M0 1A1 1 0 0 0 1 0M67 0A1 1 0 0 0 68 1M68 104A1 1 0 0 0 67 105M1 105A1 1 0 0 0 0 104"
      />
      {[52.5, 11, 94].map((y) => (
        <circle
          key={y}
          className={s.dot()}
          cx="34"
          cy={y}
          r="0.45"
        />
      ))}
    </svg>
  );
}

/**
 * One club's starters on a whole pitch, the keeper at the foot, each line a group named by its squad position so a
 * screen reader tells the keeper's spot from a striker's.
 */
export function Pitch({
  lines,
  spots,
  readOnly = false,
}: {
  lines: PitchLines;
  /** What stands on each spot by its `slot`: 0 the keeper, then each line from the back, left to right. */
  spots: ReadonlyArray<ReactNode>;
  /** No spot opens a list: a line of four or fewer gives each spot a quarter of its width. */
  readOnly?: boolean;
}) {
  const s = pitch();
  const [keeper, defence, midfield, attack] = lines;
  const rows = [
    { line: "keeper", name: LINE_NAMES[0], first: 0, size: keeper },
    { line: "defence", name: LINE_NAMES[1], first: keeper, size: defence },
    { line: "midfield", name: LINE_NAMES[2], first: keeper + defence, size: midfield },
    { line: "attack", name: LINE_NAMES[3], first: keeper + defence + midfield, size: attack },
  ] as const;
  return (
    <div className={s.ground()}>
      <div className={s.frame()}>
        <div className={s.turf()}>
          <FieldLines />
          {rows.map(({ line, name, first, size }) => (
            <div
              key={line}
              role="group"
              aria-label={textOf(name)}
              className={pitch({ line }).line()}>
              {spots.slice(first, first + size).map((spot, place) => (
                <div
                  key={place}
                  className={pitch({ quarter: readOnly && size <= 4 }).cell()}>
                  {spot}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A spot's or a mark's box: its circle over its name, as wide as its cell. */
export const markLook = tv({
  base: "grid min-h-16 w-full min-w-0 content-center justify-items-center gap-1 rounded-lg py-0.5",
  variants: {
    ground: { pitch: "text-on-brand", card: "text-fg" },
    // A spot that opens its list: the pointing hand and the one hover layer, kept while its list stands.
    pressable: { true: `cursor-pointer ${hoverLook({ host: "aria" })}` },
  },
});

const markRow = tv({
  slots: {
    root: "flex flex-wrap gap-y-2 px-1 py-3",
    cell: "flex w-1/5 min-w-0 justify-center",
  },
  variants: {
    // In the column beside the pitch, from a 42-rem box.
    beside: { true: { cell: "@2xl:w-1/4" } },
    // A read-only row: each mark 76 px wide, its name on up to two lines, the circles of a row level whatever its names.
    read: { true: { root: "items-start", cell: "w-19" } },
  },
});

/** Wrapping rows of marks under a card's subhead, each by its key, as the bench, five to a row, four beside a pitch. */
export function MarkRow({
  marks,
  beside,
  read,
}: {
  marks: ReadonlyArray<readonly [key: string | number, mark: ReactNode]>;
  beside?: boolean;
  read?: boolean;
}) {
  const row = markRow({ beside, read });
  return (
    <div className={row.root()}>
      {marks.map(([key, mark]) => (
        <div
          key={key}
          className={row.cell()}>
          {mark}
        </div>
      ))}
    </div>
  );
}

const face = tv({
  slots: {
    disc: "relative flex shrink-0 items-center justify-center rounded-full font-numeric leading-none font-semibold",
    armband:
      "absolute -end-1 -bottom-0.5 flex h-4 min-w-4 items-center justify-center rounded-sm px-0.5 font-numeric text-2xs leading-none font-bold",
    // Opposite the armband, so a captain's issue shows beside it.
    issue: "absolute -end-1 -top-0.5 flex size-4 items-center justify-center rounded-full bg-danger-solid text-on-brand",
    name: "block max-w-full px-0.5 text-xs",
  },
  variants: {
    // On the pitch the circle takes the page's ground and the words the pitch's green, which hides a marking behind them.
    ground: {
      pitch: {
        disc: "bg-bg text-fg",
        armband: "bg-on-brand text-brand-solid",
        name: "rounded-sm bg-brand-solid",
      },
      card: { disc: "bg-bg-muted text-fg", armband: "bg-brand-solid text-on-brand" },
    },
    size: { 32: { disc: "size-8 text-sm" }, 40: { disc: "size-10 text-base" } },
    // A pupil a list cannot offer.
    muted: { true: { disc: "text-fg-muted" } },
    free: { true: { disc: "border-[1.5px] border-dashed" } },
    // A pupil the Trainer must act on: the danger ring beside the warning glyph, so colour never says it alone.
    issue: { true: { disc: "border-2 border-danger" } },
    // In a row of overlapping circles, edged in the card's ground so each stands clear of the one before: the edge
    // outside the 40 px of fill, its margin giving back the room it takes.
    stacked: { true: { disc: "-m-0.5 box-content border-2 border-bg-card not-first:-ms-2" } },
    // One line cut with „…“, or on a read-only mark a second line before it is cut.
    wraps: { false: { name: "truncate" }, true: { name: "line-clamp-2 text-center wrap-break-word" } },
  },
  compoundVariants: [
    { free: true, ground: "pitch", class: { disc: "border-on-brand/60 bg-brand-solid text-on-brand" } },
    { free: true, ground: "card", class: { disc: "border-border-control bg-transparent text-fg-muted" } },
  ],
  defaultVariants: { size: 40 },
});

/** A pupil as a mark shows him, or an entry naming nobody: no number, „anonym“ for both names. */
export type PupilFace = {
  ground: "pitch" | "card";
  /** In the circle, which shows the grey figure where there is none. */
  nummer: number | null;
  /** The name under the circle, the first name and the surname's initial. */
  name: Words;
  /** The whole name, which a screen reader hears in the shown one's place. */
  spoken: Words;
  mark?: RolleMarkProps;
};

/**
 * A pupil's circle alone, as a row of overlapping circles shows it, nothing a screen reader hears: the shirt number, or
 * the initials of a pupil with none, since no name stands under it to tell two such pupils apart.
 */
export function MarkDisc({ nummer, name }: { nummer: number | null; name: Words }) {
  return (
    <span
      aria-hidden
      className={face({ ground: "card", stacked: true }).disc()}>
      {nummer === null ? initials(textOf(name)) : formatNumber(nummer)}
    </span>
  );
}

/** A spot nobody holds, its control naming the act. */
export function FreeFace({ ground }: { ground: "pitch" | "card" }) {
  return (
    <>
      <span className={face({ ground, free: true }).disc()}>
        <Icon
          glyph="create"
          size={16}
        />
      </span>
      {/* The name's line, empty and unpainted, so a free spot stands as tall as a filled one. */}
      <span className="block h-4" />
    </>
  );
}

/** The circle with the photo or the shirt number, the captain's armband and an issue's warning on it, 32 px in a list's row. */
export function PupilDisc({
  ground,
  size = 40,
  nummer,
  mark,
  photo,
  issue = false,
  muted = false,
}: Pick<PupilFace, "ground" | "nummer" | "mark"> & { size?: 32 | 40; photo?: string; issue?: boolean; muted?: boolean }) {
  const s = face({ ground, size, issue, muted });
  return (
    <span
      aria-hidden
      className={s.disc()}>
      {photo === undefined && nummer !== null ? (
        formatNumber(nummer)
      ) : (
        <Picture
          id={photo ?? null}
          kind="spieler"
          size={size}
          onFill
        />
      )}
      {mark !== undefined && <span className={s.armband()}>{mark.label}</span>}
      {issue && (
        <span className={s.issue()}>
          <Icon
            glyph="warning"
            size={12}
          />
        </span>
      )}
    </span>
  );
}

/** The name under the circle, and what a screen reader hears in its place. */
export function PupilName({ ground, wraps = false, nummer, name, spoken, mark }: PupilFace & { wraps?: boolean }) {
  return (
    <>
      <span
        aria-hidden
        className={face({ ground, wraps }).name()}>
        {textOf(name)}
      </span>
      <span className="sr-only">
        {/* The shirt number, which the circle hides from a screen reader, then a word space. */}
        {nummer !== null && `${formatNumber(nummer)} `}
        {textOf(spoken)}
        {/* A word space, so a screen reader hears the role as a word of its own. */}
        {mark !== undefined && " "}
        {mark?.spoken}
      </span>
    </>
  );
}

/** A pupil on a spot or the bench, `issue` what the Trainer must act on, its reason describing the mark's control by its id. */
export function MarkFace({ issue, wraps, ...pupil }: PupilFace & { issue?: { id: string; reason: Copy }; wraps?: boolean }) {
  return (
    <>
      <PupilDisc
        {...pupil}
        issue={issue !== undefined}
      />
      <PupilName
        {...pupil}
        wraps={wraps}
      />
      {/* Unseen, since a spot has no room for it, yet a hidden element a description names still describes. */}
      {issue !== undefined && (
        <span
          hidden
          id={issue.id}>
          {issue.reason}
        </span>
      )}
    </>
  );
}
