import { hoverLook } from "./hoverStyles";
import { tv } from "./tv";

/**
 * The card's surface alone: its hairline, its corners and its fill, which every kit box standing as a card
 * wears, so a ruling on the card's surface reaches each of them from here. A box keeps its own layout and
 * padding beside it, passed as `class`.
 */
export const cardSurface = tv({ base: "rounded-lg border border-border bg-bg-card" });

/**
 * A row or a link covering a box of the card's surface, under the pointer and pressed: the one hover layer (`bg-layer`)
 * over the card, so a button standing in the row lays its own over it, a step of its own.
 */
export const cardHover = tv({ base: hoverLook({ host: "link" }) });

/** A card's head as a ground, the one band a card, Konto's box foot and the match head stand on. */
export const headGround = tv({ base: "bg-bg-card-head" });

/**
 * The hairline parting parts stacked one under another inside one box, drawn above every part but the first.
 */
export const stacked = tv({ base: "border-t border-border first:border-t-0" });

/**
 * A list row's height, its hairline among it: 52 px at the least with a mouse, 56 on a touch screen, which takes a
 * finger's size by the pointer as every kit control does (`buttonStyles`). Every list row reads it, so the rows of one
 * list stand as tall as another's: `least` for a row that grows with its lines, `fixed` for a row of one line at
 * every width, and a kit table's row its two forms by its box's width (`Table`'s `stacks`), `table` from 42 rem, where
 * a table row takes no least height, and `stacked` below it, where the row is a grid that grows with its lines; a
 * `wide` list's part at 62 rem instead.
 */
export const rowHeight = tv({
  variants: {
    form: {
      least: "min-h-13 pointer-coarse:min-h-14",
      fixed: "h-13 pointer-coarse:h-14",
      table: "@2xl:h-13 pointer-coarse:@2xl:h-14",
      stacked: "@max-2xl:min-h-13 pointer-coarse:@max-2xl:min-h-14",
      tableWide: "@min-[62rem]:h-13 pointer-coarse:@min-[62rem]:h-14",
      stackedWide: "@max-[62rem]:min-h-13 pointer-coarse:@max-[62rem]:min-h-14",
    },
  },
  defaultVariants: { form: "least" },
});

/**
 * The kit's label rung: small muted capitals, set apart by their tracking. Every label on the rung wears it, so one
 * ruling on the rung reaches each of them from here.
 */
export const smallCaps = tv({ base: "text-xs font-medium tracking-caps text-fg-muted uppercase" });

/**
 * The column head's look: the label rung over a hairline, on the card's own fill. A table's
 * head row reads it, and so does every subhead parting the groups inside one card, such as a line-up's starters
 * and bench or the season card's last and next match, through `GroupHead`: a card's head is the one band it
 * carries, so a group inside it is headed as a column is and never by a second band.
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

/**
 * The base every kit table extends, a list's, the Tabelle's standing and a line-up's, so each reads as every other list
 * of the kit and a ruling on a table's cells reaches all three from here.
 */
export const tableBase = tv({
  slots: {
    sheet: "w-full border-collapse text-sm",
    headRow: columnHead().rule(),
    // The column head's look, which every subhead inside a card shares, so the heads never compete with the card's
    // band.
    head: columnHead().text(),
    cell: "px-3 whitespace-nowrap",
    // The name takes the room the other columns leave.
    name: "w-full px-3 py-2",
    // A row's last cell, as narrow as what it holds: a chevron, or a line-up's act.
    end: "w-0 pe-3",
  },
});

/**
 * How a row holds its name and its chips, wherever the chips stand on the name's line: a list's stacked row, a card's,
 * a seat's, a party's and a line-up's alike. The chips stand directly after the name, to its right, and the name gives
 * way to them: the line is a wrapping flex row, which breaks by its items' hypothetical sizes (CSS Flexible Box Layout
 * 1, 9.3). The name's group, the name and a player's mark after it, has the name's least width for its basis, 5 rem,
 * and grows to its words and no further, so the chips follow a short name where its words end, a long name is cut with
 * „…“ beside them, and chips the line cannot hold beside the name's least width take the next line. An address is
 * never cut (`AddressWords`), so its least is a line of an address, the 20 characters an address column takes at the
 * least (`Table`'s `line` width without its padding): beside chips that leave it less, it would break over three
 * lines.
 *
 * The chips stand side by side and move as one: they part only on a line of their own too narrow for both. The name's
 * words stand in a track that may shrink to nothing, so they count nothing towards the least width of what holds the
 * line, which a table cell reads (`nameLine`). A plaque stands before the line, never in it: it is taller than a line
 * of words, and beside the line it stands centred on the name over its chips, where in the line
 * it would raise the name's line under them. A list from 42 rem (62 in a `wide` list) is a table and holds its chips in a column of their own
 * instead (`table`).
 */
export const nameWithChips = tv({
  slots: {
    line: "flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5",
    head: "grid max-w-max min-w-0 grow basis-20 auto-cols-max grid-flow-col grid-cols-[minmax(0,max-content)] items-center gap-2",
    name: "min-w-0 truncate",
    chips: "flex max-w-full flex-wrap items-center gap-x-2 gap-y-0.5",
  },
  variants: {
    // The chips beside the address's first line.
    address: {
      true: { line: "items-start", head: "basis-38 items-start" },
    },
    // After a plaque, in the room it leaves.
    led: {
      true: { line: "flex-1" },
    },
    // A card's row sets its name in the medium weight.
    card: {
      true: { name: "font-medium" },
    },
  },
});

/**
 * A card's row that carries acts, a record's and a seat's: the card's own width decides where they stand (`@container`
 * on the row or its list), the same for every row of that card, never a row's content and never the screen, since the
 * rail and a card grid resize the box under one viewport. From 32 rem the acts stand beside the words, at the row's
 * end, and on one line under the words in a narrower box, so the words, the grey line among them, keep
 * the row's whole width there. The chevron of a row that opens a record is the row's last column in both, centred on
 * the row's height.
 *
 * 32 rem is the least box that holds a name and its chip beside two acts: of its 512 px the row's padding and chevron
 * take 62 and the widest two acts 235, which leaves the words 215.
 */
export const actRow = tv({
  slots: {
    // No column gap: a row without acts leaves their column empty, and a gap beside it would take 12 px off its words.
    frame: `grid ${rowHeight()} items-center px-4 py-3`,
    words: "col-start-1 grid min-w-0 gap-0.5",
    // Positioned above a row's stretched link, so a press on an act does the act rather than open the record.
    acts: "relative z-10 col-start-1 row-start-2 mt-2 flex items-center gap-2 @lg:col-start-2 @lg:row-start-1 @lg:ms-3 @lg:mt-0",
    end: "col-start-2 row-span-2 row-start-1 ms-3 flex self-stretch @lg:col-start-3 @lg:row-span-1",
    line: "text-xs text-fg-muted",
  },
  variants: {
    // Whether the row ends in the chevron's column.
    opens: {
      true: { frame: "grid-cols-[minmax(0,1fr)_auto] @lg:grid-cols-[minmax(0,1fr)_auto_auto]" },
      false: { frame: "grid-cols-[minmax(0,1fr)] @lg:grid-cols-[minmax(0,1fr)_auto]" },
    },
    // The rows' acts are side acts (`SideActs`), which stand at the row's end beside the words at every width, as a
    // chevron does: their labelled buttons in a wide box, and the one „⋯“ they fold into in a narrow one.
    sideActs: {
      true: { frame: "grid-cols-[minmax(0,1fr)_auto]", acts: "col-start-2 row-start-1 ms-3 mt-0" },
    },
  },
});

/**
 * A card's look, shared by the server-rendered `Card` and `CardLink` and the client `CardFold`, so a
 * ruling on the card's surface, its head's fill or a row's hover changes one recipe. Kept apart from the
 * client module, whose every export a Server Component would receive as a reference it cannot call.
 *
 * A box of the card's surface, its head one step above it. Its body is rows, or fields with the card's
 * padding around them.
 */
export const card = tv({
  slots: {
    // `content-start` packs the rows at the top: a card stretched to a grid neighbour's height gives the spare
    // height to nothing, where auto rows would split it between the head and the body and grow the head.
    root: `grid content-start overflow-hidden ${cardSurface()} text-fg`,
    head: `grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 border-b border-border ${headGround()} px-4 py-3`,
    title: "text-base font-semibold break-words",
    count: "col-start-2 row-start-1 font-numeric text-sm text-fg-muted",
    // A chip at the head's end, in the count's place: the season card's state.
    end: "col-start-2 row-start-1 flex self-center",
    line: "col-span-2 text-sm text-fg-muted",
    // A grid item is never narrower than its content by default, so a wide table would be cut at the card's
    // edge; the body shrinks to the card instead, where the table truncates its names or scrolls as its page
    // allows.
    body: "min-w-0",
    chevron: "",
  },
  variants: {
    body: {
      rows: {},
      fields: { body: "p-4" },
    },
    // The head is the fold's button, the whole width, its title after the chevron. A folded card is its head
    // alone, so the line between head and body is the body's, and goes with it; the chevron turns to point
    // down while the body shows. Under the pointer and pressed the head takes the one hover layer over its band, as
    // every pressable row answers the pointer.
    fold: {
      true: {
        root: "group/fold",
        head: `w-full cursor-pointer border-b-0 text-left ${hoverLook({ host: "aria" })}`,
        title: "flex items-center gap-2",
        // A folded body stays in the box as `hidden="until-found"`, which hides its content alone and draws its border,
        // so the line is drawn only while the body shows.
        body: "border-t border-border [&[hidden]]:border-t-0",
        chevron: "flex shrink-0 text-fg-muted transition-transform duration-(--motion-state) group-data-expanded/fold:rotate-90",
      },
    },
  },
});
