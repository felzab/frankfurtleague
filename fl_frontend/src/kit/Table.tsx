import { Fragment } from "react";

import { boundBy, LINE_SEPARATOR, lineOf, textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";

import { AddressWords, addressWords, isAddress } from "./AddressWords";
import { cardHover, cardSurface, nameWithChips, rowHeight, stacked, tableBase } from "./cardStyles";
import { Chip } from "./Chip";
import { CutRow, CutText } from "./CutText";
import { EmptyState } from "./EmptyState";
import { Link } from "./Link";
import { RolleMark } from "./RolleMark";
import { RowEnd } from "./RowEnd";
import { RowPress } from "./RowPress";
import { TeamPlaque } from "./TeamPlaque";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { Route } from "next";
import type { ReactElement } from "react";
import type { AddressText } from "./AddressWords";
import type { ChipProps } from "./Chip";
import type { Clear, EmptyStateProps } from "./EmptyState";
import type { RolleMarkProps } from "./RolleMark";
import type { Plaque } from "./TeamPlaque";

/** A column after the name: its head, and how its values set. */
type TableColumn = {
  key: string;
  label: Copy;
  /** Figures, set in Inter with columns that line up, centred under their head. */
  figures?: boolean;
  /**
   * What the column holds, which sets the least it takes, so its edges stand at one place while every value fits; a
   * column stating none holds free text, whose width is the record's.
   */
  width?: "count" | "code" | "word" | "date" | "instant" | "excerpt" | "phone" | "line";
  /**
   * A value that may run longer than its column, cut with „…“ only once the row is full and whole in its tooltip, which
   * a touch never shows, so a `stack` table, whose rows open nothing, cuts no column.
   */
  cut?: true;
} & (
  | { hideOnPhone?: false; narrow?: never; onLine?: never }
  /**
   * A secondary column, left out below 42 rem (62 in a `wide` list), what it holds standing where a phone still reaches
   * it, a page or a dialog the row opens or the row's line, never an act's question.
   */
  | { hideOnPhone: true; narrow?: never; onLine?: LineForm }
  /**
   * The one fact short enough to stand beside a name on a phone, left out below 20 rem, at most a date's width, which
   * leaves the name 184 px at 360 px.
   */
  | { narrow: true; hideOnPhone?: never; width?: "count" | "code" | "word" | "date"; onLine?: LineForm }
);

/**
 * How a column a box leaves out stands on a stacked row's muted line: its value alone where the value says what it is,
 * or after its label where it does not, „Nr. 19“.
 */
type LineForm = "value" | "labelled";

export type TableRow = {
  id: string;
  /** The record's name, marked where it is an address; with `href` the whole row opens the record. */
  name: Words | AddressText;
  /** What a list read whole is searched by in the row's place, where a search reaches past the name; the name included. */
  words?: string;
  /** A club's plaque before its name, or before a name of the club's own, such as a scorer's. */
  plaque?: Plaque;
  /**
   * A 32-px picture leading the row, centred over its name and its line on a stacked row and beside its name in a table's;
   * a press in it lifts itself over the row's link.
   */
  picture?: ReactElement;
  /** The role a player's row holds in its squad, the boxed letter directly after the name and before any chip. */
  mark?: RolleMarkProps;
  /** Where the row's record stands: after the name on its line, and in a table's status column. */
  chip?: ChipProps;
  /** Beside `chip`, where the last mail of a row that mails met trouble: the delivery's chip, as a seat's. */
  delivery?: ChipProps;
  /** Why the row's record was turned away, on a line of its own under the name, in the danger colour. */
  refusal?: Copy;
  /** The row's values, by column key; an address is marked, so the row's line breaks it after its „@“. */
  cells: Readonly<Record<string, Words | AddressText>>;
  /** A row that no longer counts, such as a disqualified team's: its text and its plaque muted. */
  muted?: boolean;
  /** The muted line under the name, cut as a name is; a stacked row's holds the columns its box leaves out before it. */
  line?: Words;
} & (
  | {
      href?: Route;
      /**
       * What the whole row does where it leads to a step of the page rather than to an address, such as a bulk's check
       * page back to a card: a client page's own, since a function cannot cross from the server.
       */
      onOpen?: () => void;
      acts?: never;
    }
  | {
      href?: never;
      onOpen?: never;
      /** The side acts of a record that opens no page of its own; a table none of whose rows takes any draws no act column. */
      acts?: ReactElement;
    }
);

export type TableProps = {
  label: Copy;
  nameLabel: Copy;
  /**
   * The status column of a list whose rows carry a state, and whether a row may carry the delivery's chip beside it, which
   * makes the column give way as a cut column does.
   */
  state?: { label: Copy; delivery?: true };
  columns: ReadonlyArray<TableColumn>;
  rows: ReadonlyArray<TableRow>;
  /** What stands in the rows' place when there are none: a list's cause, or „Nichts offen.“ over a list of what waits. */
  empty: EmptyStateProps | Clear;
  /** The rows alone, without the table's own box, inside a card's body, whose box already holds them. */
  bare?: boolean;
  /**
   * A table of sentences rather than figures, such as the privacy notice's retention table, its cells wrapping and its
   * rows stacking below 42 rem.
   */
  prose?: boolean;
  /**
   * A table whose cells hold more than a narrow row shares with its name, stacking below 42 rem; its rows open nothing,
   * so its name wraps at every width, where a cut name's rest would stand nowhere a touch reaches.
   */
  stack?: boolean;
  /**
   * A list whose table form needs 62 rem rather than 42, such as the address changes' two addresses beside the widest
   * chip and two labelled acts: its rows stack below that width, so no row outgrows a list row's height or its box.
   */
  wide?: boolean;
};

/** A table's heads, its columns and how its cells set, which a page states once, beside the rows it reads. */
export type TableHead = Pick<TableProps, "nameLabel" | "state" | "columns" | "stack" | "wide">;

export type TableBody = Omit<TableProps, keyof TableHead>;

/**
 * The table's look, the list's own width picking its rows' form, since the rail resizes the box under one viewport;
 * stacked, several lines are what no table row can be, so the table is a grid there and its rows subgrids.
 */
const table = tv({
  extend: tableBase,
  slots: {
    part: "",
    row: `relative ${stacked()}`,
    // A prose or a stack table's cell's column label on a stacked row, drawn for the eye alone: the read head names the
    // column.
    label: "",
    // Cut on one line in a table, so the row keeps its height, and wrapping on a stacked row, where a touch reaches no
    // tooltip.
    refusal: "grid grid-cols-[minmax(0,max-content)] text-xs text-danger",
    whole: "",
    lineWords: "truncate",
    // Its one track may shrink to nothing, which leaves the words out of the column's least width.
    line: "grid grid-cols-[minmax(0,max-content)] text-xs text-fg-muted",
    state: "px-3",
    // In the name's line on a table's row, which Safari before 27 takes as no containing block (WebKit bug 240961), and
    // against a stacked row, a grid in every engine, so it stands centred over the name and its line there.
    picture: "flex items-center",
    chips: nameWithChips().chips(),
    lineChips: "",
    // The acts' last cell, as narrow as its buttons, as the chevrons' is, and the acts in it, on one line.
    acts: "w-0 pe-3",
    actsLine: "flex items-center gap-2",
  },
  variants: {
    align: {
      start: { head: "text-start", cell: "text-start" },
      // A head wider than its figures reads as one column with them only centred over them.
      figure: { head: "text-center", cell: "text-center" },
    },
    figures: {
      true: { cell: "font-numeric" },
    },
    // A cut column's words count nothing towards its least width, which its head's `width` alone sets.
    cut: {
      true: {},
    },
    // The name and each column that gives way are the only automatic columns: the name's `w-full` would make it a percent
    // column, which the layout widens first, and so cut a value beside a name with room to spare.
    shares: {
      true: {},
    },
    pair: {
      true: {},
    },
    // A phone is a box narrower than 42 rem, judged by the box's own width: a column has one width over all its rows,
    // so no row's name can decide.
    phone: {
      hidden: { head: "@max-2xl:hidden", cell: "@max-2xl:hidden" },
      // From 20 rem a date column, the chevron and the padding leave a name some twenty characters.
      narrow: { head: "@max-xs:hidden", cell: "@max-xs:hidden" },
      shown: {},
    },
    // A column's least width, on its head cell: a `min-width`, which raises the min-content width the automatic layout
    // leaves every column but the name, where a `<col>`'s width does not and `fixed` would cut a longer value.
    width: {
      count: { head: "min-w-12" },
      code: { head: "min-w-16" },
      word: { head: "min-w-24" },
      // A date stands at the start in the numeric face, never as `figures`, which would centre it.
      date: { head: "min-w-28", cell: "font-numeric" },
      instant: { head: "min-w-40", cell: "font-numeric" },
      excerpt: { head: "min-w-40" },
      phone: { head: "min-w-44" },
      line: { head: "min-w-44 @4xl:min-w-72" },
      // The longest chip any status column carries, so no chip arriving after the first paint widens the column, as
      // Firefox, which paints a table while it parses it, would show.
      chip: { head: "min-w-47" },
    },
    // In a box narrower than 42 rem the column heads are read but not drawn, and each cell draws its column's label
    // before its words.
    prose: {
      true: {
        head: "@max-2xl:sr-only",
        row: "@max-2xl:grid @max-2xl:gap-1 @max-2xl:px-3 @max-2xl:py-3",
        name: "w-auto py-3 align-top @max-2xl:col-start-1 @max-2xl:px-0 @max-2xl:py-0 @max-2xl:font-semibold",
        cell: "py-3 align-top whitespace-normal @max-2xl:col-start-1 @max-2xl:grid @max-2xl:grid-cols-[4rem_minmax(0,1fr)] @max-2xl:gap-x-3 @max-2xl:px-0",
        label: "text-xs text-fg-muted @2xl:hidden",
      },
    },
    // Below 42 rem each row is one column of `minmax(0, 1fr)`, which a long word cannot widen, its cells each after their
    // column's label.
    stack: {
      true: {
        head: "@max-2xl:sr-only",
        row: "@max-2xl:grid @max-2xl:grid-cols-1 @max-2xl:gap-1 @max-2xl:px-3 @max-2xl:py-3",
        name: "@max-2xl:col-start-1 @max-2xl:w-auto @max-2xl:px-0 @max-2xl:py-0",
        // Words wrapping rather than cut, a long address breaking anywhere rather than widening the row.
        whole: "wrap-anywhere whitespace-normal",
        cell: "@max-2xl:col-start-1 @max-2xl:grid @max-2xl:grid-cols-[4rem_minmax(0,1fr)] @max-2xl:gap-x-3 @max-2xl:px-0 @max-2xl:text-start @max-2xl:wrap-anywhere @max-2xl:whitespace-normal",
        label: "text-xs text-fg-muted @2xl:hidden",
      },
    },
    // Where a list's rows are stacked; `none` is a table whose rows stack in a form of their own, a `prose` and a `stack`
    // table's, and `wide` a list whose table form needs 62 rem, its classes `list`'s at that width.
    stacks: {
      none: { row: rowHeight({ form: "table" }) },
      list: {
        sheet: "@max-2xl:grid",
        part: "@max-2xl:contents",
        headRow: "@max-2xl:col-span-full @max-2xl:grid @max-2xl:grid-cols-subgrid",
        head: "@max-2xl:row-start-1 @max-2xl:leading-10",
        row: `${rowHeight({ form: "table" })} @max-2xl:col-span-full @max-2xl:grid ${rowHeight({ form: "stacked" })} @max-2xl:grid-cols-subgrid @max-2xl:content-center @max-2xl:items-center @max-2xl:py-1 pointer-coarse:@max-2xl:py-1.5`,
        name: "@max-2xl:contents",
        // A stacked row's chips stand on its name's line.
        state: "@max-2xl:hidden",
        line: "@max-2xl:col-start-1 @max-2xl:-col-end-2 @max-2xl:row-start-2 @max-2xl:px-3 @max-2xl:pt-0.5",
        picture: "@max-2xl:absolute @max-2xl:inset-y-0",
        lineWords: "@max-2xl:wrap-anywhere @max-2xl:whitespace-normal",
        refusal: "@max-2xl:col-start-1 @max-2xl:-col-end-2 @max-2xl:row-start-3 @max-2xl:px-3 @max-2xl:pt-0.5",
        cell: "@max-2xl:row-start-1",
        end: "@max-2xl:-col-start-2 @max-2xl:row-span-4 @max-2xl:row-start-1 @max-2xl:flex @max-2xl:w-auto @max-2xl:items-center",
        // The cell's size counts nothing, since a cell spanning the lines would share the taller button's height out over
        // them and stand a lone name above the button's centre.
        acts: "@max-2xl:-col-start-2 @max-2xl:-col-end-1 @max-2xl:row-span-4 @max-2xl:row-start-1 @max-2xl:flex @max-2xl:w-11 @max-2xl:items-center @max-2xl:px-0 @max-2xl:pe-3 @max-2xl:contain-size pointer-coarse:@max-2xl:w-13",
        actsLine: "@2xl:justify-end",
      },
      wide: {
        sheet: "@max-[62rem]:grid",
        part: "@max-[62rem]:contents",
        headRow: "@max-[62rem]:col-span-full @max-[62rem]:grid @max-[62rem]:grid-cols-subgrid",
        head: "@max-[62rem]:row-start-1 @max-[62rem]:leading-10",
        row: `${rowHeight({ form: "tableWide" })} @max-[62rem]:col-span-full @max-[62rem]:grid ${rowHeight({ form: "stackedWide" })} @max-[62rem]:grid-cols-subgrid @max-[62rem]:content-center @max-[62rem]:items-center @max-[62rem]:py-1 pointer-coarse:@max-[62rem]:py-1.5`,
        name: "@max-[62rem]:contents",
        state: "@max-[62rem]:hidden",
        line: "@max-[62rem]:col-start-1 @max-[62rem]:-col-end-2 @max-[62rem]:row-start-2 @max-[62rem]:px-3 @max-[62rem]:pt-0.5",
        picture: "@max-[62rem]:absolute @max-[62rem]:inset-y-0",
        lineWords: "@max-[62rem]:wrap-anywhere @max-[62rem]:whitespace-normal",
        refusal: "@max-[62rem]:col-start-1 @max-[62rem]:-col-end-2 @max-[62rem]:row-start-3 @max-[62rem]:px-3 @max-[62rem]:pt-0.5",
        cell: "@max-[62rem]:row-start-1",
        end: "@max-[62rem]:-col-start-2 @max-[62rem]:row-span-4 @max-[62rem]:row-start-1 @max-[62rem]:flex @max-[62rem]:w-auto @max-[62rem]:items-center",
        acts: "@max-[62rem]:-col-start-2 @max-[62rem]:-col-end-1 @max-[62rem]:row-span-4 @max-[62rem]:row-start-1 @max-[62rem]:flex @max-[62rem]:w-11 @max-[62rem]:items-center @max-[62rem]:px-0 @max-[62rem]:pe-3 @max-[62rem]:contain-size pointer-coarse:@max-[62rem]:w-13",
        actsLine: "@min-[62rem]:justify-end",
      },
    },
    // Where the chips on the name's line show: at every width on a table that names no status column, and on the
    // stacked rows alone of a list that names one, whose column holds them in the table form.
    chipsOnLine: {
      always: {},
      stacked: {},
    },
    // A head that holds no track of a stacked row: the status column's, whose chips stand on the name's line there, and
    // the chevrons' and the acts', which name nothing.
    lone: {
      true: {},
    },
    // Clipped to itself, since Safari before 27 stretches every row's link over the whole table (WebKit bug 240961).
    linked: {
      true: { row: `${cardHover()} [clip-path:inset(0)]` },
    },
    muted: {
      true: { row: "text-fg-muted" },
    },
    // What stands under a led name, and the name's head over it, start where the name does: 32 px and a gap of 12.
    pictured: {
      true: {
        head: "before:inline-block before:w-11 before:content-['']",
        line: "grid-cols-[2rem_minmax(0,max-content)] gap-x-3 *:col-start-2",
        refusal: "grid-cols-[2rem_minmax(0,max-content)] gap-x-3 *:col-start-2",
      },
    },
  },
  compoundVariants: [
    // Restated after the variants, so a `prose` or a `stack` table's stacked row, whose cells are grids there, never
    // draws a column a narrow box leaves out: the merger keeps the later of two `display` classes.
    { phone: "hidden", class: { head: "@max-2xl:hidden", cell: "@max-2xl:hidden" } },
    // A secondary column leaves wherever the rows stack, as a phone's do.
    { phone: "hidden", stacks: "wide", class: { head: "@max-[62rem]:hidden", cell: "@max-[62rem]:hidden" } },
    { chipsOnLine: "stacked", stacks: "list", class: { lineChips: "@2xl:hidden" } },
    { chipsOnLine: "stacked", stacks: "wide", class: { lineChips: "@min-[62rem]:hidden" } },
    // In a stacked list a cut value counts nothing towards its track, which its head's least width alone sets.
    { cut: true, stacks: "list", class: { cell: "@max-2xl:contain-inline-size" } },
    { cut: true, stacks: "wide", class: { cell: "@max-[62rem]:contain-inline-size" } },
    // The table form alone: a stacked row's cells are grid items, which `w-0` would draw as wide as nothing.
    { shares: true, stacks: "list", class: { name: "@2xl:w-auto", cell: "@2xl:w-0", state: "@2xl:w-0" } },
    { shares: true, stacks: "list", cut: true, class: { cell: "@2xl:w-auto" } },
    { shares: true, stacks: "list", pair: true, class: { state: "@2xl:w-auto" } },
    { shares: true, stacks: "wide", class: { name: "@min-[62rem]:w-auto", cell: "@min-[62rem]:w-0", state: "@min-[62rem]:w-0" } },
    { shares: true, stacks: "wide", cut: true, class: { cell: "@min-[62rem]:w-auto" } },
    { shares: true, stacks: "wide", pair: true, class: { state: "@min-[62rem]:w-auto" } },
    { lone: true, stacks: "list", class: { head: "@max-2xl:hidden" } },
    { lone: true, stacks: "wide", class: { head: "@max-[62rem]:hidden" } },
  ],
});

/**
 * How a table's rows stack: a list's by its box, below 42 rem or a `wide` list's below 62 rem, and not as a list's where
 * the table has a stacked form of its own, a `prose` and a `stack` table, which stacks below 42 rem.
 */
type Stacks = "none" | "list" | "wide";

const stacksOf = (kind: { prose: boolean; stack: boolean; wide: boolean }): Stacks =>
  kind.prose || kind.stack ? "none" : kind.wide ? "wide" : "list";

/**
 * Where a row's chips stand on its name's line: at every width on a table that names no status column, on the stacked
 * rows alone of a list that names one, and never on a table whose rows never stack and whose column always holds them.
 */
type ChipsOnLine = "always" | "stacked" | "never";

const chipsOnLineOf = (state: TableProps["state"], stacks: Stacks): ChipsOnLine =>
  state === undefined ? "always" : stacks === "none" ? "never" : "stacked";

/** Whether a column stands on a phone: left out, drawn where it fits, or drawn at every width. */
function phoneOf(column: TableColumn) {
  if (column.hideOnPhone === true) return "hidden";
  return column.narrow === true ? "narrow" : "shown";
}

/** How a column sets, for its head and its cells alike. */
const columnLook = (column: TableColumn, stacks: Stacks) =>
  ({
    align: column.figures === true ? "figure" : "start",
    phone: phoneOf(column),
    width: column.width,
    cut: column.cut === true,
    stacks,
  }) as const;

/**
 * The tracks of a stacked list, the name's taking the room the others leave but never less than 5 rem, 8 led by a
 * plaque or a picture; inline, for a count no class can name.
 */
function stackedTracks(stacks: Stacks, columns: ReadonlyArray<TableColumn>, led: boolean) {
  if (stacks === "none") return undefined;
  const name = `minmax(${led ? "8rem" : "5rem"}, 1fr)`;
  // `repeat` counts from 1: a count of 0 voids the whole declaration, the name's track with it.
  return { gridTemplateColumns: columns.length === 0 ? `${name} auto` : `${name} repeat(${String(columns.length)}, auto) auto` };
}

/**
 * A column's track in a stacked list, for its head and its cells alike: stated, since the grid's own placement would
 * stand a cell in the first free track, and a table cell ignores it.
 */
const stackedTrack = (stacks: Stacks, index: number) => (stacks === "none" ? undefined : { gridColumnStart: index + 2 });

/** A cell's value: its words, cut with „…“ in a cut column. */
function Cell({ cell, cut }: { cell: Words | undefined; cut: boolean }) {
  if (cell === undefined) return null;
  if (cut)
    return (
      // A track that may shrink to nothing, so the words count whole towards the column's widest and nothing towards its
      // least, which a cell's own `max-width`, undefined on a cell by CSS 2.1, could not tell apart.
      <span className="grid grid-cols-[minmax(0,max-content)]">
        <CutText
          text={textOf(cell)}
          className="truncate"
        />
      </span>
    );
  return textOf(cell);
}

/** A part of a stacked row's line standing for a column its box leaves out. */
type LinePart = { key: string; words: Words | AddressText; label?: Copy; narrow: boolean };

/** The words a cell holds where it holds nothing, which state no fact on a line. */
const NOTHING: ReadonlySet<string> = new Set([COPY.shared.noValue, COPY.shared.notProvided, ""]);

/**
 * The parts of a row's line, a narrow column's leading, since it shows below 20 rem alone, where every other part shows
 * too, so the „·“ after it shows with it.
 */
function linePartsOf(columns: ReadonlyArray<TableColumn>, row: TableRow): LinePart[] {
  const parts = columns.flatMap((column) => {
    const words = row.cells[column.key];
    if (column.onLine === undefined || words === undefined || NOTHING.has(textOf(words))) return [];
    return [{ key: column.key, words, narrow: column.narrow === true, ...(column.onLine === "labelled" ? { label: column.label } : {}) }];
  });
  return [...parts.filter((part) => part.narrow), ...parts.filter((part) => !part.narrow)];
}

/** Where a part of a secondary column leaves: in the list's table form, where its column shows. */
const tableGone = (stacks: Stacks) => (stacks === "wide" ? "@min-[62rem]:hidden" : "@2xl:hidden");

/** Where a line of parts alone leaves: where the widest-shown of its columns shows again. */
const lineGone = (parts: readonly LinePart[], stacks: Stacks) => (parts.some((part) => !part.narrow) ? tableGone(stacks) : "@xs:hidden");

const partText = (part: LinePart) => (part.label === undefined ? textOf(part.words) : boundBy(part.label, textOf(part.words)));

/**
 * The muted line under the name: the parts standing for the columns the box leaves out, each shown where its column is
 * not, then the row's own `line`.
 */
function RowLine({
  parts,
  line,
  stacks,
  className,
}: {
  parts: readonly LinePart[];
  line: Words | undefined;
  stacks: Stacks;
  className: string;
}) {
  const own = line === undefined ? null : textOf(line);
  return (
    <CutText
      text={own ?? lineOf(parts.map(partText))}
      className={className}>
      {parts.map((part, index) => (
        <span
          key={part.key}
          className={part.narrow ? "@xs:hidden" : tableGone(stacks)}>
          {isAddress(part.words) ? (
            <>
              {/* The label bound to the address's start, which breaks after its „@“ alone. */}
              {part.label === undefined ? null : boundBy(part.label, "")}
              <AddressWords address={textOf(part.words)} />
            </>
          ) : (
            partText(part)
          )}
          {index < parts.length - 1 || own !== null ? LINE_SEPARATOR : null}
        </span>
      ))}
      {own}
    </CutText>
  );
}

/**
 * A row's name line, its least width stated, since a cut name in a flex row would count whole towards it, a table cell
 * being never narrower than its content's least width, and push the table past its box.
 */
const nameLine = tv({
  base: "flex items-center gap-2",
  variants: {
    shape: {
      // A prose table's name wraps, and its longest word is the least width of its column.
      wraps: "min-w-0",
      name: "min-w-20",
      plaque: "min-w-32",
      picture: "min-w-32 gap-3",
    },
    stacks: {
      none: "",
      list: "@max-2xl:col-start-1 @max-2xl:row-start-1 @max-2xl:px-3",
      wide: "@max-[62rem]:col-start-1 @max-[62rem]:row-start-1 @max-[62rem]:px-3",
    },
    // An address wraps instead, a chip beside its first line.
    address: { true: "items-start" },
  },
});

/** What a table's name line sets apart from every other row's: its wrapping line and the name's group in it. */
const nameParts = tv({
  slots: {
    line: "",
    group: "",
    words: "min-w-0",
  },
  variants: {
    // A prose table's name wraps, a part of the line itself.
    wraps: {
      true: { group: "contents" },
    },
    // A prose and a stack table's name and an address wrap; every other name is cut with „…“.
    cut: {
      true: { words: "truncate" },
    },
  },
});

function Chips({ row }: { row: TableRow }) {
  return (
    <>
      {row.chip !== undefined && <Chip {...row.chip} />}
      {row.delivery !== undefined && <Chip {...row.delivery} />}
    </>
  );
}

/**
 * The name cell, a club's plaque standing before the name's line, so the cut never takes it, and outside the row's
 * link, whose stretched box still covers it.
 */
function NameCell({
  row,
  prose,
  stack,
  stacks,
  chipsOnLine,
  shares,
  lineParts,
}: {
  row: TableRow;
  prose: boolean;
  stack: boolean;
  stacks: Stacks;
  chipsOnLine: ChipsOnLine;
  lineParts: readonly LinePart[];
  /** Whether the list holds a column that gives way, which shares the row's free room with the name. */
  shares: boolean;
}) {
  const s = table({
    prose,
    stack,
    stacks,
    chipsOnLine: chipsOnLine === "never" ? undefined : chipsOnLine,
    shares,
    pictured: row.picture !== undefined,
  });
  const { plaque, picture } = row;
  const name = textOf(row.name);
  const address = isAddress(row.name);
  const words = address ? <AddressWords address={name} /> : name;
  const opens = row.onOpen === undefined ? words : <RowPress onPress={row.onOpen}>{words}</RowPress>;
  const shape = prose ? "wraps" : picture !== undefined ? "picture" : plaque === undefined ? "name" : "plaque";
  const held = nameWithChips({ address, led: true });
  const parts = nameParts({ wraps: prose, cut: !prose && !stack && !address });
  return (
    <td
      role="cell"
      className={s.name()}>
      <span className={nameLine({ shape, stacks, address })}>
        {picture !== undefined && (
          <span className="w-8 shrink-0">
            {/* Centred by no transform, whose stacking context would hold the press under the row's link. */}
            <span className={s.picture()}>{picture}</span>
          </span>
        )}
        {plaque !== undefined && (
          <TeamPlaque
            plaque={plaque}
            muted={row.muted === true}
          />
        )}
        <span className={held.line({ class: parts.line() })}>
          <span className={held.head({ class: parts.group() })}>
            <CutText
              text={name}
              className={parts.words({ class: address ? addressWords({ class: s.whole() }) : s.whole() })}>
              {row.href === undefined ? (
                opens
              ) : (
                <Link
                  href={row.href}
                  placement="row">
                  {words}
                </Link>
              )}
            </CutText>
            {row.mark !== undefined && <RolleMark {...row.mark} />}
          </span>
          {/* Drawn twice in a list with a status column, here and in the column's cell, since no CSS moves a box between
              the two; the one not shown is `display: none`, so it is not read either. */}
          {chipsOnLine !== "never" && (row.chip !== undefined || row.delivery !== undefined) && (
            <span className={held.chips({ class: s.lineChips() })}>
              <Chips row={row} />
            </span>
          )}
        </span>
      </span>
      {(row.line !== undefined || lineParts.length > 0) && (
        <span className={s.line({ class: row.line === undefined ? lineGone(lineParts, stacks) : "" })}>
          <RowLine
            parts={lineParts}
            line={row.line}
            stacks={stacks}
            className={s.lineWords()}
          />
        </span>
      )}
      {row.refusal !== undefined && (
        <span className={s.refusal()}>
          <CutText
            text={row.refusal}
            className={s.lineWords()}
          />
        </span>
      )}
    </td>
  );
}

/**
 * A list of records, its table, rows, heads and cells carrying their roles in writing, since a stacked row's
 * `display: grid` drops the semantics an engine infers from the elements alone.
 */
export function Table({ label, nameLabel, state, columns, rows, empty, bare = false, prose = false, stack = false, wide = false }: TableProps) {
  // Any row's acts give the whole table its column, whose head names nothing, as the chevrons' does.
  const hasActs = rows.some((row) => row.acts !== undefined);
  const stacks = stacksOf({ prose, stack, wide });
  const pair = state?.delivery === true;
  const shares = pair || columns.some((column) => column.cut === true);
  const parts = table({ stacks, shares, pair });
  const leadsOn = (row: TableRow) => row.href !== undefined || row.onOpen !== undefined;
  const isLinked = rows.some(leadsOn);
  const kind = { prose, stack, stacks };
  const pictured = rows.some((row) => row.picture !== undefined);
  return (
    // `w-full`: a Section's grid starts its children, which would shrink the table and cut its cells.
    <div className={bare ? "@container w-full overflow-x-auto" : cardSurface({ class: "@container w-full overflow-x-auto" })}>
      {rows.length === 0 ? (
        <EmptyState {...empty} />
      ) : (
        <table
          role="table"
          aria-label={label}
          className={parts.sheet()}
          style={stackedTracks(stacks, columns, pictured || rows.some((row) => row.plaque !== undefined))}>
          <thead className={parts.part()}>
            <tr
              role="row"
              className={parts.headRow()}>
              <th
                role="columnheader"
                scope="col"
                className={table({ align: "start", prose, stack, stacks, pictured }).head()}>
                {nameLabel}
              </th>
              {state !== undefined && (
                <th
                  role="columnheader"
                  scope="col"
                  className={table({ align: "start", width: "chip", stacks, lone: true }).head()}>
                  {state.label}
                </th>
              )}
              {columns.map((column, index) => (
                <th
                  key={column.key}
                  role="columnheader"
                  scope="col"
                  className={table({ ...columnLook(column, stacks), prose, stack }).head()}
                  style={stackedTrack(stacks, index)}>
                  {column.label}
                </th>
              ))}
              {/* The chevrons' column and the acts' name nothing, so their head is no header cell. */}
              {isLinked && (
                <td
                  role="cell"
                  className={table({ prose, stack, stacks, lone: true }).head()}
                />
              )}
              {hasActs && (
                <td
                  role="cell"
                  className={table({ stacks, lone: true }).head()}
                />
              )}
            </tr>
          </thead>
          <tbody className={parts.part()}>
            {rows.map((row) => {
              // A row its name's link or press stretches over shows the cut words under the pointer, in any cell, as the
              // stretched name's tooltip.
              const Stretched = leadsOn(row) ? CutRow : Fragment;
              return (
                <tr
                  key={row.id}
                  role="row"
                  className={table({ linked: leadsOn(row), muted: row.muted === true, ...kind }).row()}>
                  <Stretched>
                    <NameCell
                      row={row}
                      prose={prose}
                      stack={stack}
                      stacks={stacks}
                      chipsOnLine={chipsOnLineOf(state, stacks)}
                      lineParts={linePartsOf(columns, row)}
                      shares={shares}
                    />
                    {state !== undefined && (
                      <td
                        role="cell"
                        className={parts.state()}>
                        <span className={parts.chips()}>
                          <Chips row={row} />
                        </span>
                      </td>
                    )}
                    {columns.map((column, index) => {
                      const s = table({
                        ...columnLook(column, stacks),
                        figures: column.figures === true,
                        prose,
                        stack,
                        shares,
                      });
                      return (
                        <td
                          key={column.key}
                          role="cell"
                          className={s.cell()}
                          style={stackedTrack(stacks, index)}>
                          {(prose || stack) && (
                            <span
                              aria-hidden
                              className={s.label()}>
                              {column.label}
                            </span>
                          )}
                          <Cell
                            cell={row.cells[column.key]}
                            cut={column.cut === true}
                          />
                        </td>
                      );
                    })}
                    {isLinked && (
                      <td
                        role="cell"
                        className={table(kind).end()}>
                        {leadsOn(row) && <RowEnd />}
                      </td>
                    )}
                    {hasActs && (
                      <td
                        role="cell"
                        className={parts.acts()}>
                        {row.acts !== undefined && <div className={parts.actsLine()}>{row.acts}</div>}
                      </td>
                    )}
                  </Stretched>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
