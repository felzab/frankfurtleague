import { tv } from "./tv";

/**
 * The rail's shared parts, kept apart from its client module, whose every export the frame drawn on the server would
 * receive as a reference it cannot call.
 */

/** The rail's id, which the strip's toggle names in `aria-controls`; one rail stands in a document. */
export const RAIL_ID = "rail";

/** Words of the rail that fade as it collapses, clipped by the box they stand in rather than wrapped. */
export const railFade = tv({ base: "transition-opacity duration-(--motion-in) group-data-collapsed:opacity-0" });

/**
 * A rail link's 18-px glyph, in a 24-px box while the rail is collapsed: the list's 12-px inset, the link's
 * 12 and the box's 3 centre it in the 72-px rail, which no step of the spacing scale does with 18 px alone.
 */
export const railGlyph = tv({ base: "flex shrink-0 justify-center group-data-collapsed:w-6" });

/** The rung a few entries are named on, a step under a section's title, each place adding its own spacing. */
export const groupHeading = tv({ base: "text-xs font-medium text-fg-muted" });

/**
 * The editor's bar at the foot of the viewport, on desktop as tall as the rail's foot beside it, so the two top
 * hairlines are one line.
 */
export const editorBarLook = tv({
  slots: {
    bar: "sticky bottom-0 z-10 flex h-(--rail-bar) items-center border-t border-border bg-bg px-4 [view-transition-name:bar] lg:h-(--rail-foot) lg:px-8",
    // Ends at its right, so the save stays put as the status line starts or stops speaking.
    row: "mx-auto flex w-full max-w-form items-center justify-end gap-4 lg:text-end",
  },
});
