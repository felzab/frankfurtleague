import { textOf } from "@/core/copy";
import { formatNumber } from "@/core/format";

import { hoverLook } from "./hoverStyles";
import { Icon } from "./Icon";
import { Picture } from "./Picture";
import { PicturePress } from "./PictureViewer";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { ReactNode } from "react";
import type { ViewedPicture } from "./PictureViewer";
import type { RolleMarkProps } from "./RolleMark";

/** A formation's lines, the keeper's first, then each outfield line from the back, by how many spots each holds. */
export type PitchLines = readonly [number, number, number, number];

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
    // A read-only line of four or fewer gives each name a quarter of the width, since a visitor has no list to open.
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
 * One club's starters on a whole pitch, the keeper at the foot. Each line is a group named by its squad position, so a
 * screen reader tells the keeper's spot from a striker's, which the eye reads from the pitch.
 */
export function Pitch({
  lines,
  lineNames,
  spots,
  readOnly = false,
}: {
  lines: PitchLines;
  /** Each line's name, the keeper's first: the squad's position word for it. */
  lineNames: readonly [Words, Words, Words, Words];
  /** What stands on each spot by its `slot`: 0 the keeper, then each line from the back, left to right. */
  spots: ReadonlyArray<ReactNode>;
  /** A visitor's pitch, which nobody changes: a line of four or fewer gives each spot a quarter of its width. */
  readOnly?: boolean;
}) {
  const s = pitch();
  const [keeper, defence, midfield, attack] = lines;
  const rows = [
    { line: "keeper", name: lineNames[0], first: 0, size: keeper },
    { line: "defence", name: lineNames[1], first: keeper, size: defence },
    { line: "midfield", name: lineNames[2], first: keeper + defence, size: midfield },
    { line: "attack", name: lineNames[3], first: keeper + defence + midfield, size: attack },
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

/** A spot's or a mark's box: its circle over its name, as wide as its cell, never below a touch's 44 px. */
export const markLook = tv({
  base: "grid min-h-16 w-full min-w-0 content-center justify-items-center gap-1 rounded-lg py-0.5",
  variants: {
    ground: { pitch: "text-on-brand", card: "text-fg" },
    // A spot that opens its menu: the pointing hand and the one hover layer, kept while its menu stands.
    pressable: { true: `cursor-pointer ${hoverLook({ host: "aria" })}` },
    // A pupil the squad no longer holds: dimmed on the pitch alone, since a card's dimmed note would read below 4.5:1.
    muted: { true: "" },
  },
  compoundVariants: [{ ground: "pitch", muted: true, class: "opacity-60" }],
});

/** Wrapping rows of marks under a card's subhead, as the bench, five to a row, four beside a pitch. */
export const markRow = tv({
  slots: {
    root: "flex flex-wrap gap-y-2 px-1 py-3",
    cell: "flex w-1/5 min-w-0 justify-center",
  },
  variants: {
    // In the column beside the pitch, from a 42-rem box.
    beside: { true: { cell: "@2xl:w-1/4" } },
    // A visitor's row: each mark 76 px wide, its name on up to two lines, the circles of a row level whatever its names.
    read: { true: { root: "items-start", cell: "w-19" } },
  },
});

const face = tv({
  slots: {
    disc: "relative flex size-10 shrink-0 items-center justify-center rounded-full font-numeric text-base leading-none font-semibold",
    armband:
      "absolute -end-1 -bottom-0.5 flex h-4 min-w-4 items-center justify-center rounded-sm px-0.5 font-numeric text-2xs leading-none font-bold",
    name: "block max-w-full px-0.5 text-xs",
    note: "block max-w-full truncate px-0.5 text-xs",
  },
  variants: {
    // On the pitch the circle takes the page's ground and the words the pitch's green, which hides a marking behind them.
    ground: {
      pitch: {
        disc: "bg-bg text-fg",
        armband: "bg-on-brand text-brand-solid",
        name: "rounded-sm bg-brand-solid",
        note: "rounded-sm bg-brand-solid",
      },
      card: { disc: "bg-bg-muted text-fg", armband: "bg-brand-solid text-on-brand" },
    },
    free: { true: { disc: "border-[1.5px] border-dashed" } },
    // A note under the name: why the save refuses the pupil, ringed, or that the squad no longer holds them.
    note: { danger: { disc: "border-2 border-danger" }, muted: {} },
    // In a row of overlapping circles, edged in the card's ground so each stands clear of the one before.
    stacked: { true: { disc: "border-2 border-bg-card not-first:-ms-1.5" } },
    // One line cut with „…“, or on the read-only pitch a second line before it is cut.
    wraps: { false: { name: "truncate" }, true: { name: "line-clamp-2 text-center wrap-break-word" } },
  },
  compoundVariants: [
    { free: true, ground: "pitch", class: { disc: "border-on-brand/60 bg-brand-solid text-on-brand" } },
    { free: true, ground: "card", class: { disc: "border-border-control bg-transparent text-fg-muted" } },
    { note: "danger", ground: "pitch", class: { note: "bg-danger-solid" } },
    { note: "danger", ground: "card", class: { note: "text-danger" } },
    { note: "muted", ground: "card", class: { note: "text-fg-muted" } },
  ],
});

type PupilFace = {
  kind: "pupil";
  /** In the circle, which shows the grey figure for a pupil without one. */
  nummer: number | null;
  /** The pupil's photo, in the circle in the number's place, which a press opens in the viewer. */
  photo?: ViewedPicture;
  /** The name under the circle, the first name and the surname's initial. */
  name: Words;
  /** The whole name, which a screen reader hears in the shown one's place. */
  spoken: Words;
  mark?: RolleMarkProps;
};

/** An entry naming nobody: the grey figure, named by `name`. */
type NamelessFace = { kind: "nameless"; name: Words };

type FaceProps = {
  ground: "pitch" | "card";
  wraps?: boolean;
} & (
  | (PupilFace & {
      /** Shown under the name, its id describing the mark's control. */
      note?: { id: string; text: Copy; tone: "danger" | "muted" };
    })
  | NamelessFace
  /** A spot nobody holds, its control naming the act. */
  | { kind: "free" }
);

/** A mark as a visitor reads it: a pupil, or an entry naming nobody. */
export type ReadFace = PupilFace | NamelessFace;

/** A pupil's circle alone, as a row of overlapping circles shows it: no name, no armband, nothing a screen reader hears. */
export function MarkDisc({ nummer }: { nummer: number | null }) {
  return (
    <span
      aria-hidden
      className={face({ ground: "card", stacked: true }).disc()}>
      {nummer === null ? (
        <Picture
          id={null}
          kind="spieler"
          size={40}
        />
      ) : (
        formatNumber(nummer)
      )}
    </span>
  );
}

/**
 * What a spot or a mark shows: the circle with the photo or the shirt number, the captain's armband on it, and the name
 * under it.
 */
export function MarkFace(props: FaceProps) {
  const { ground, wraps = false } = props;
  const note = props.kind === "pupil" ? props.note : undefined;
  const s = face({ ground, wraps, free: props.kind === "free", ...(note === undefined ? {} : { note: note.tone }) });
  if (props.kind === "free") {
    return (
      <>
        <span className={s.disc()}>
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
  if (props.kind === "nameless") {
    return (
      <>
        <span className={s.disc()}>
          <Picture
            id={null}
            kind="spieler"
            size={40}
          />
        </span>
        <span className={s.name()}>{textOf(props.name)}</span>
      </>
    );
  }
  const disc = (
    <span
      aria-hidden
      className={s.disc()}>
      {props.photo !== undefined || props.nummer === null ? (
        <Picture
          id={props.photo?.id ?? null}
          kind="spieler"
          size={40}
        />
      ) : (
        formatNumber(props.nummer)
      )}
      {props.mark !== undefined && <span className={s.armband()}>{props.mark.label}</span>}
    </span>
  );
  return (
    <>
      {props.photo === undefined ? (
        disc
      ) : (
        <PicturePress
          kind="spieler"
          picture={props.photo}>
          {disc}
        </PicturePress>
      )}
      <span
        aria-hidden
        className={s.name()}>
        {textOf(props.name)}
      </span>
      {note !== undefined && (
        // Hidden from the control's name, the note still describes it through its id.
        <span
          aria-hidden
          id={note.id}
          className={s.note()}>
          {note.text}
        </span>
      )}
      <span className="sr-only">
        {/* The shirt number, which the circle hides from a screen reader, then a word space. */}
        {props.nummer !== null && `${formatNumber(props.nummer)} `}
        {textOf(props.spoken)}
        {/* A word space, so a screen reader hears the role as a word of its own. */}
        {props.mark !== undefined && " "}
        {props.mark?.spoken}
      </span>
    </>
  );
}

/** A visitor's mark, its photo pressed to view, its name on up to two lines, as no list names the pupil in whole. */
export function ReadMark({ ground, face: read }: { ground: "pitch" | "card"; face: ReadFace }) {
  return (
    <span className={markLook({ ground })}>
      <MarkFace
        {...read}
        ground={ground}
        wraps
      />
    </span>
  );
}

/** A visitor's wrapping row of marks under a card's subhead, as a line-up's bench. */
export function ReadMarkRow({ faces }: { faces: ReadonlyArray<ReadFace> }) {
  const row = markRow({ read: true });
  return (
    <div className={row.root()}>
      {faces.map((read, place) => (
        <div
          // A visitor's marks carry no id, and the row never reorders.
          key={place}
          className={row.cell()}>
          <ReadMark
            ground="card"
            face={read}
          />
        </div>
      ))}
    </div>
  );
}
