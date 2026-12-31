import { hoverLook } from "./hoverStyles";
import { tv } from "./tv";

/** The card's surface alone, which every kit box standing as a card wears, its layout and padding passed as `class`. */
export const cardSurface = tv({ base: "rounded-lg border border-border bg-bg-card" });

/**
 * A row or a link covering a box of the card's surface, under the pointer and pressed: the one hover layer over the
 * card, so a button standing in the row lays its own over it, a step of its own.
 */
export const cardHover = tv({ base: hoverLook({ host: "link" }) });

/**
 * A table's row its link covers, clipped to itself, since Safari before 27 stretches every row's link over the whole
 * table (WebKit bug 240961).
 */
export const linkedRow = tv({ base: `${cardHover()} [clip-path:inset(0)]` });

export const headGround = tv({ base: "bg-bg-card-head" });

export const stacked = tv({ base: "border-t border-border first:border-t-0" });

/**
 * A list row's height, which every list row reads so one list's rows stand as tall as another's; `table` sets a fixed
 * height from 42 rem, since a table row takes no least height.
 */
export const rowHeight = tv({
  variants: {
    form: {
      least: "min-h-13 pointer-coarse:min-h-14",
      fixed: "h-13 pointer-coarse:h-14",
      table: "@2xl:h-13 pointer-coarse:@2xl:h-14",
      stacked: "stacked:h-auto stacked:min-h-13 pointer-coarse:stacked:h-auto pointer-coarse:stacked:min-h-14",
    },
  },
  defaultVariants: { form: "least" },
});

/** The kit's label rung, which every label on it wears. */
export const smallCaps = tv({ base: "text-xs font-medium tracking-caps text-fg-muted uppercase" });

/**
 * The column head's look, which a subhead parting the groups inside a card wears too, since a card's head is the one
 * band it carries.
 */
export const columnHead = tv({
  slots: {
    // On a table's head row, the row its heads share; on a subhead, the subhead itself.
    rule: "border-b border-border",
    text: smallCaps({ class: "h-10 whitespace-nowrap" }),
  },
  variants: {
    // In line with what the head stands over: a table's 12-px cells, or a card's 16-px rows such as a match's.
    inset: {
      cells: { text: "px-3" },
      rows: { text: "px-4" },
    },
  },
  defaultVariants: { inset: "cells" },
});

/** The base every kit table extends, so each reads as every other list of the kit. */
export const tableBase = tv({
  slots: {
    sheet: "w-full border-collapse text-sm",
    headRow: columnHead().rule(),
    head: columnHead().text(),
    cell: "px-3 whitespace-nowrap",
    // The name takes the room the other columns leave.
    name: "w-full px-3 py-2",
    end: "w-0 pe-3",
  },
});

/**
 * How a row holds its name and the chips directly after it: a wrapping flex row, which breaks by its items' hypothetical
 * sizes, so chips the line cannot hold beside the name's least width take the next line.
 */
export const nameWithChips = tv({
  slots: {
    line: "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5",
    // Grows from the name's least width, 5 rem, to its words and no further, the words standing in a track that may
    // shrink to nothing, so they count nothing towards the least width of what holds the line.
    head: "grid max-w-max min-w-0 grow basis-20 auto-cols-max grid-flow-col grid-cols-[minmax(0,max-content)] items-center gap-2",
    name: "min-w-0",
    // Side by side, parting only on a line of their own too narrow for both.
    chips: "flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5",
  },
  variants: {
    // An address is never cut, so its least is a line of 20 characters, below which beside chips it would break over
    // three lines.
    address: {
      true: { line: "items-start", head: "basis-38 items-start" },
    },
    // After a plaque, which stands outside the line, since inside it the taller plaque would raise the name's line.
    led: {
      true: { line: "flex-1" },
    },
    card: {
      true: { name: "line-clamp-2 font-medium wrap-break-word" },
    },
  },
});

/**
 * A card's row that carries acts, which the card's own width places, never the screen, since the rail and a card grid
 * resize the box under one viewport.
 */
export const actRow = tv({
  slots: {
    // No column gap: a row without acts leaves their column empty, and a gap beside it would take 12 px off its words.
    frame: `grid ${rowHeight()} items-center px-4 py-3`,
    words: "col-start-1 grid min-w-0 gap-0.5",
    // Above a row's stretched link, so a press on an act does the act; beside the words from 32 rem, the least box that
    // holds a name and its chip beside the widest two acts.
    acts: "relative z-10 col-start-1 row-start-2 mt-2 flex flex-wrap items-center gap-2 @lg:col-start-2 @lg:row-start-1 @lg:ms-3 @lg:mt-0",
    end: "col-start-2 row-start-1 ms-3 flex self-stretch @lg:col-start-3",
    line: "text-xs text-fg-muted",
  },
  variants: {
    opens: {
      true: { frame: "grid-cols-[minmax(0,1fr)_auto] @lg:grid-cols-[minmax(0,1fr)_auto_auto]" },
      false: { frame: "grid-cols-[minmax(0,1fr)] @lg:grid-cols-[minmax(0,1fr)_auto]" },
    },
    // The second row is the acts' line: spanned without acts, it would take half the least height and lift the name.
    withActs: {
      true: { end: "row-span-2 @lg:row-span-1" },
    },
    // Side acts stand at the row's end beside the words at every width, as a chevron does, folding into one „⋯“ in a
    // narrow box; under the words where only enlarged text makes the box too narrow for both.
    sideActs: {
      true: {
        frame: "grid-cols-[minmax(0,1fr)_auto]",
        acts: "col-start-2 row-start-1 ms-3 mt-0 @max-[11rem]:col-start-1 @max-[11rem]:row-start-2 @max-[11rem]:ms-0 @max-[11rem]:mt-2",
      },
    },
  },
});

/**
 * A card's look, shared by the server-rendered cards and the client fold, kept apart from the client module, whose
 * every export a Server Component would receive as a reference it cannot call.
 */
export const card = tv({
  slots: {
    // `content-start` packs the rows at the top: a card stretched to a grid neighbour's height gives the spare
    // height to nothing, where auto rows would split it between the head and the body and grow the head.
    root: `grid content-start overflow-hidden ${cardSurface()} text-fg`,
    head: `grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 border-b border-border ${headGround()} px-4 py-3`,
    title: "text-base font-semibold break-words",
    count: "col-start-2 row-start-1 font-numeric text-sm text-fg-muted",
    // A chip at the head's end, in the count's place.
    end: "col-start-2 row-start-1 flex self-center",
    line: "col-span-2 text-sm text-fg-muted",
    // A grid item is never narrower than its content by default, so a wide table would be cut at the card's edge; the
    // body shrinks to the card instead.
    body: "min-w-0",
    chevron: "",
  },
  variants: {
    body: {
      rows: {},
      fields: { body: "p-4" },
    },
    // A folded card is its head alone, so the line between head and body is the body's, and goes with it.
    fold: {
      true: {
        root: "group/fold",
        head: `w-full cursor-pointer items-center border-b-0 text-left ${hoverLook({ host: "aria" })}`,
        title: "flex items-center gap-2",
        // A folded body stays in the box as `hidden="until-found"`, which hides its content alone and draws its border,
        // so the line is drawn only while the body shows.
        body: "border-t border-border [&[hidden]]:border-t-0",
        chevron: "flex shrink-0 text-fg-muted transition-transform duration-(--motion-state) group-data-expanded/fold:rotate-90",
      },
    },
  },
});
