import { hoverLook } from "./hoverStyles";
import { tv } from "./tv";

/** A field's root fills its column, so a box's grid can place every child at its own width without a field narrowing. */
export const fieldRoot = tv({ base: "group flex w-full min-w-0 flex-col gap-1.5" });

/**
 * The one rhythm of a form's fields, 16 px from one to the next, which is the whole space between two fields, since no
 * line is reserved under a field.
 */
export const fieldStack = tv({ base: "grid w-full min-w-0 grid-cols-[minmax(0,1fr)] justify-items-start gap-4" });

export const fieldLabel = tv({ base: "self-start text-sm font-medium text-fg" });

export const requiredMark = tv({ base: "text-danger" });

/** The lock after a locked field's label, inline, so a label-left row still cuts its label rather than push its field out. */
// Lucide leaves half a unit of its 24-unit canvas below the lock's ink at the 12-px glyph's 3-unit stroke: 0.25 px.
export const lockMark = tv({ base: "ms-1.5 inline-flex align-[-0.25px] text-fg-muted" });

/** The words under a field, standing only while it has some, wrapping rather than cut, since its end is what a person acts on. */
export const messageLine = tv({
  base: "text-xs",
  variants: {
    width: {
      // Adds nothing to the width a field is laid out at, so it never widens a field sized by its content.
      field: "contain-inline-size",
      // A note inside a list's entry, which its words size.
      words: "",
    },
    tone: {
      description: "text-fg-muted",
      consequence: "text-warn",
      danger: "text-danger",
    },
  },
  defaultVariants: { width: "field" },
});

/** A form's status line, at its acts, never cut, since a sentence's end is what says what happened. */
export const statusLine = tv({
  // A line can hold an address, and `wrap-break-word`'s word still counts whole in the width of a grid track around the
  // line, pushing the acts out of their box.
  base: "text-sm wrap-anywhere",
  variants: {
    placement: {
      row: "min-w-0 flex-1",
      column: "",
    },
    tone: {
      changes: "text-fg",
      success: "text-success",
      // An act that partly happened: neither of the two beside it.
      warn: "text-warn",
      danger: "text-danger",
    },
  },
});

/** A danger row's second line, a word wrapping anywhere, since the line can name a record's own words, an address among them. */
export const dangerConsequence = tv({ base: "text-xs wrap-anywhere text-fg-muted" });

/**
 * The edge a value is typed into, transparent so it takes the fill it stands on; the edge is an inset ring, which takes
 * no room, so a part filling the frame, a date's calendar button or a combo box's arrow, is the frame's whole height.
 */
export const fieldFrame = tv({
  // A read-only field keeps its text colour, since its value is the record's own data to read; the hover is React
  // Aria's `data-hovered`, which a touch never sets. Under enlarged text a touch screen takes the smaller
  // size too, never under the 16 px iOS zooms in below, so that a date fits its field.
  base: "rounded-lg bg-transparent text-sm text-fg inset-ring inset-ring-border-control transition-[color,outline-color,box-shadow] duration-(--motion-state) group-data-invalid:inset-ring-danger group-data-readonly:cursor-default group-data-readonly:inset-ring-border data-disabled:opacity-50 not-group-data-disabled:not-group-data-invalid:not-group-data-readonly:data-hovered:inset-ring-fg-muted data-invalid:inset-ring-danger pointer-coarse:text-base pointer-coarse:@max-[17rem]:text-[length:max(16px,var(--text-sm))]",
  variants: {
    // A field's width says what it holds, since a person reads the length of a field as the length of its answer.
    width: {
      // As wide as its value, by `holds`, at every screen width.
      short: "h-8 max-w-full pointer-coarse:h-10",
      // One width for every value whose length varies, which a narrower column cuts to its own.
      standard: "h-8 w-full max-w-field pointer-coarse:h-10",
      // Free text: its box's whole width, at four lines.
      full: "min-h-26 w-full resize-none py-2",
    },
    // The count and one more for the caret, in the field's own figures so the width grows with the reader's font size,
    // inside the two 12-px insets with 2 px to spare.
    holds: {
      // A score, a count.
      2: "w-[calc(3ch+1.625rem)]",
      // A shirt number, a minute, a price, a postcode, a house number, a time's „19:30“.
      5: "w-[calc(6ch+1.625rem)]",
      // A birthdate, typed alone.
      10: "w-[calc(11ch+1.625rem)]",
      // A date's „14.03.2027“ and its calendar button: the ten figures and one more inside the 12-px start inset, then
      // the button, as wide as the field is tall.
      calendar: "w-[calc(11ch+2.75rem)] pointer-coarse:w-[calc(11ch+3.25rem)]",
    },
    // A frame holding the value alone takes the padding; a frame grouping a value and a button keeps its start.
    inset: {
      full: "px-3",
      start: "ps-3",
      // A search field's magnifier stands where the padding would.
      none: "",
    },
    // A select's trigger holds its value and the arrow beside it, the arrow inside the frame's end.
    layout: {
      value: "",
      trigger: "flex items-center justify-between gap-2 pe-2 text-start",
      // A date or a combo box: the typed value, then a button as tall and as wide as the field.
      group: "flex items-center overflow-hidden",
    },
    // Figures are set in Inter, with columns that line up.
    figures: {
      true: "font-numeric",
    },
  },
  // A select's trigger holding a count: the count and one more, the 12-px start inset, the 8-px gap, the 16-px arrow and
  // the 8-px end inset, with 2 px to spare as a text field keeps them.
  compoundVariants: [{ layout: "trigger", holds: 2, class: "w-[calc(3ch+2.875rem)]" }],
});

/**
 * A short field whose value has a unit, „€“ after a price, the unit inside the frame so the field keeps the box's one
 * left edge; the value's room is set on the input, whose figures the count is measured in.
 */
export const fieldUnit = tv({
  slots: {
    frame: "flex w-fit items-center gap-1.5",
    value: "h-full min-w-0 bg-transparent font-numeric group-data-readonly:cursor-default",
    unit: "shrink-0 text-fg",
  },
  variants: {
    holds: {
      2: { value: "w-[calc(3ch+0.125rem)]" },
      5: { value: "w-[calc(6ch+0.125rem)]" },
    },
  },
});

/** The glyph saying what a press on the field opens, at half on a read-only field, the tone a disabled glyph takes. */
export const fieldSignifier = tv({ base: "text-fg-muted group-data-readonly:opacity-50" });

/** The button at a field's end, a date's calendar or a combo box's arrow. */
export const fieldButton = tv({
  extend: fieldSignifier,
  base: `flex h-full w-8 shrink-0 items-center justify-center transition-colors duration-(--motion-state) @max-[17rem]:w-6 pointer-coarse:w-10 pointer-coarse:@max-[17rem]:w-6 ${hoverLook({ host: "aria", answer: "full" })}`,
});

/** A calendar's way to the month before or after: a control of its own size, since the calendar's head has no height to fill. */
export const monthArrow = tv({
  base: `flex size-8 shrink-0 items-center justify-center rounded-md text-fg-muted transition-colors duration-(--motion-state) data-disabled:cursor-default data-disabled:opacity-50 pointer-coarse:size-10 ${hoverLook({ host: "aria", answer: "full" })}`,
});

/** The text a combo box or a search field is typed into, filling its frame between the frame's other parts. */
export const groupInput = tv({ base: "h-full min-w-0 flex-1 truncate bg-transparent group-data-readonly:cursor-default" });

/** A search field's magnifier, at the frame's start. */
export const searchGlyph = tv({ base: "flex shrink-0 items-center ps-3 pe-2 text-fg-muted" });

/** A search field's text, without the clearing cross WebKit draws inside a search input. */
export const searchInput = tv({ base: "h-full min-w-0 flex-1 bg-transparent [&::-webkit-search-cancel-button]:hidden" });

/** A search field's clearing button, there only once something is typed. */
export const searchClear = tv({ extend: fieldButton, base: "group-data-empty:invisible" });

/** The six code boxes, centred in the column as every code entry sets them, with the code's one input laid over them. */
export const codeRow = tv({ base: "relative flex justify-center gap-2" });

/** The six boxes at full size, which a phone narrows, where they stand under a sentence's start. */
export const codeAlign = tv({ variants: { align: { center: {}, start: "max-w-76" } } });

/**
 * One drawn code box, a square of at most 44 px, so on a phone narrower than the six at full size they stay square and
 * narrow together.
 */
export const codeBox = tv({
  base: "flex aspect-square max-w-11 min-w-0 flex-1 items-center justify-center rounded-lg border border-border-control bg-transparent font-numeric text-xl font-semibold text-fg transition-colors duration-(--motion-state) group-data-disabled:opacity-50 group-data-invalid:border-danger",
});

/**
 * The code's input over its boxes: its own text, caret and selection transparent, so the boxes show the
 * digits; 16 px, so a phone does not zoom in on focus.
 */
export const codeInput = tv({
  base: "absolute inset-0 size-full bg-transparent text-base text-transparent caret-transparent selection:bg-transparent",
});

/** One segment of a date or a time, an empty one's placeholder in capitals, „TT.MM.JJJJ“, as German forms write it. */
export const dateSegment = tv({ base: "rounded-md caret-transparent data-placeholder:text-fg-muted data-placeholder:uppercase" });

/** The weekdays over a date's calendar, in the caption grade. */
export const calendarHead = tv({ base: "pb-1 text-xs font-medium text-fg-muted" });

/**
 * A day in a date's calendar, which React Aria's calendar focuses by the keys alone and marks `data-hovered` under the
 * pointer, so the pointer lays the one hover layer on a day as the keys' focus does; seven days never pass a phone's
 * width, whatever its text size.
 */
export const calendarCell = tv({
  base: `flex size-8 cursor-pointer items-center justify-center rounded-md font-numeric text-sm transition-colors duration-(--motion-state) data-disabled:cursor-default data-disabled:opacity-50 data-outside-month:text-fg-muted data-selected:bg-fg data-selected:text-bg pointer-coarse:size-[min(2.5rem,(100vw-2.5rem)/7)] ${hoverLook({ host: "aria" })}`,
});

/**
 * A checkbox or a switch with its message line: the drawn box's column, then the label's, so the line under
 * the row starts where the label does, whatever the box's width.
 */
export const toggleField = tv({ base: "grid w-full grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-1.5" });

/**
 * A checkbox, a radio or a switch with its label, the row its press target, at least 40 px on a touch screen, the
 * kit's control height, past the 24 px WCAG 2.5.8's target size asks.
 */
export const toggleRow = tv({
  base: "group/toggle cursor-pointer items-start text-sm text-fg data-disabled:cursor-default data-disabled:opacity-50 data-readonly:cursor-default pointer-coarse:py-2.5",
  variants: {
    // A radio's answer stands alone; a checkbox's or a switch's row takes its field's two columns.
    in: {
      list: "flex gap-2.5",
      field: "col-span-2 grid grid-cols-subgrid",
    },
  },
});

/** The drawn box of a checkbox or a radio, a pixel down so it centres on the label's first line. */
export const toggleBox = tv({
  base: `mt-px flex size-4.5 shrink-0 items-center justify-center border transition-colors duration-(--motion-state) ${hoverLook({ host: "toggle" })}`,
  variants: {
    shape: {
      square: "rounded-sm",
      round: "rounded-full",
    },
    selected: {
      true: "border-brand bg-brand text-bg",
      false: "bg-transparent",
    },
    // A required box left empty at the send: the red edge every other field's error shows.
    invalid: {
      true: "",
      false: "",
    },
  },
  compoundVariants: [
    { selected: false, invalid: false, class: "border-border-control" },
    { selected: false, invalid: true, class: "border-danger" },
  ],
});

/**
 * A checkbox's or a switch's message line, a grid, so the line inside it is a block at its own 16-px height rather than
 * an inline span set in the page's taller line box.
 */
export const toggleLine = tv({ base: "col-start-2 grid empty:hidden" });

/**
 * A radio group's answers, one under another in a column of flex items rather than a grid, whose track an answer
 * holding one long unbroken word would widen past its column.
 */
export const radioList = tv({ base: "flex flex-col gap-2" });

export const choiceCard = tv({
  slots: {
    card: `grid cursor-pointer grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 rounded-lg border border-border-control bg-transparent p-4 text-sm text-fg transition-colors duration-(--motion-state) data-disabled:cursor-default data-disabled:opacity-50 data-readonly:cursor-default data-selected:border-brand data-selected:inset-ring-1 data-selected:inset-ring-brand ${hoverLook({ host: "aria" })}`,
    title: "font-semibold",
  },
});

/**
 * The field React Aria wraps each answer in, drawing no box of its own, so each button stands in its group's row, list
 * or grid as the answer itself.
 */
export const choiceField = tv({ base: "contents" });

export const radioDot = tv({ base: "size-2.5 rounded-full bg-bg" });

/**
 * A switch's track, a pixel down so its top stands level with a checkbox's box; off, its 1-px edge in the fields' edge
 * colour shows it against the page in either theme.
 */
export const switchTrack = tv({
  base: `mt-px flex h-5 w-9 shrink-0 items-center rounded-full px-0.5 transition-colors duration-(--motion-state) ${hoverLook({ host: "toggle" })}`,
  variants: {
    selected: {
      // In the ground's colour as its thumb is, so the layer steps the fill as it does a chosen box's.
      true: "bg-brand text-bg",
      // Drawn inside the track, so the edge moves neither the track nor its thumb.
      false: "bg-bg-muted inset-ring inset-ring-border-control",
    },
  },
});

export const switchThumb = tv({
  base: "size-4 rounded-full transition-[transform,background-color] duration-(--motion-state)",
  variants: {
    selected: {
      true: "translate-x-4 bg-bg",
      // Off, the thumb is the mark that says so, which WCAG holds to 3:1 against the muted track: the muted ink, where
      // the control edge's grey and the page's ground fall under it.
      false: "translate-x-0 bg-fg-muted",
    },
  },
});

/**
 * The pop-up the help behind a card's ⓘ opens in, 320 px so a few sentences wrap at one measure, in the control edge,
 * which stands apart from the box beneath it where the hairline is lost on it.
 */
export const popoverSurface = tv({
  base: "w-popover max-w-panel rounded-lg border border-border-control bg-bg-overlay p-3 text-sm text-fg shadow-menu transition-opacity duration-(--motion-in) data-entering:opacity-0 data-exiting:opacity-0 data-exiting:duration-(--motion-out)",
});

/** One entry of the menu a select or a combo box opens: a fill when the pointer or the arrow keys reach it. */
export const menuItem = tv({
  base: "group/entry flex min-h-8 cursor-pointer items-center justify-between gap-2 rounded-md px-3 text-sm text-fg data-disabled:cursor-default pointer-coarse:min-h-10 pointer-coarse:text-base",
});

/** An option's label or swatch, at half where it cannot be chosen, the note beside it saying why at full strength. */
export const optionFace = tv({ base: "group-data-disabled/entry:opacity-50" });

/** A short choice drawn as buttons: a segmented control of a single choice, or the toggle boxes of a small multi-select. */
export const choiceGroup = tv({
  base: "flex",
  variants: {
    kind: {
      // Never wraps, since a wrapped segment would stand outside its frame's one line, over what follows; a box narrower
      // than its words cuts each segment's words with „…“. Under enlarged text the frame grows with its lines instead.
      segmented:
        "inline-flex h-8 max-w-full self-start rounded-lg border border-border-control bg-transparent p-0.5 group-data-invalid:border-danger @max-[17rem]:h-auto @max-[17rem]:flex-wrap pointer-coarse:h-10 pointer-coarse:@max-[17rem]:h-auto",
      // A refused choice edges each box not chosen in red, a chosen one keeping its mark; each box is the button inside
      // its answer's field, two levels down.
      boxes: "flex-wrap gap-2 group-data-invalid:*:*:not-data-selected:border-danger",
    },
  },
});

/** One answer of that choice, a chosen box tinted so an accepted box stands apart from a declined one on a card too. */
export const choiceButton = tv({
  base: "inline-flex cursor-pointer items-center justify-center text-sm font-medium whitespace-nowrap text-fg transition-colors duration-(--motion-state) data-disabled:cursor-default data-disabled:opacity-50 data-readonly:cursor-default data-selected:font-semibold",
  variants: {
    kind: {
      // Drawn inside its frame's inset and edge, its press target reaching over both to the frame's whole 32 or 40 px,
      // the kit's control height WCAG 2.5.8's target size asks on a touch screen.
      segmented: `relative h-full rounded-md border border-transparent before:absolute before:-inset-x-px before:-inset-y-1 data-selected:border-border-control data-selected:bg-bg-muted @max-[17rem]:h-auto @max-[17rem]:min-h-8 @max-[17rem]:grow ${hoverLook({ host: "aria" })}`,
      boxes: `h-8 min-w-16 rounded-lg border border-border-control bg-transparent px-3 data-selected:border-brand data-selected:bg-brand/12 pointer-coarse:h-10 ${hoverLook({ host: "aria" })}`,
    },
    // A segment holds words at the boxes' width, or a glyph alone, as wide as a control is tall, muted until chosen.
    content: {
      words: "",
      glyph: "",
    },
  },
  compoundVariants: [
    { kind: "segmented", content: "words", class: "min-w-16 px-3" },
    {
      kind: "segmented",
      content: "glyph",
      class: `w-8 text-fg-muted data-selected:text-fg pointer-coarse:w-10 ${hoverLook({ host: "aria", answer: "words" })}`,
    },
  ],
  defaultVariants: { content: "words" },
});
