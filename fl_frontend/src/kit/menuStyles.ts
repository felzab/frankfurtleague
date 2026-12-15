import { tv } from "./tv";

// Apart from the fields' looks, since every page draws a link or a menu, and a page holding no field then loads none.

export const menuPopover = tv({
  base: "overflow-auto rounded-lg bg-bg-overlay p-1 shadow-menu transition-opacity duration-(--motion-in) data-entering:opacity-0 data-exiting:opacity-0 data-exiting:duration-(--motion-out)",
  variants: {
    // A menu keeps a floor of 224 px, so a short list of words does not open as a sliver.
    fit: {
      content: "max-w-panel min-w-(--trigger-width)",
      menu: "min-w-56",
      trigger: "w-(--trigger-width) min-w-56",
      // A head standing still over a list that scrolls inside, wide enough for a pupil's whole name.
      list: "flex w-90 flex-col overflow-hidden p-0",
    },
  },
});

/**
 * How a chosen entry is marked, with no fill, so the entry under the pointer or the keys takes the one hover layer
 * alone; the rail's current page is drawn from `aria-current`, so the page a screen reader hears marked is the one drawn.
 */
export const entryMark = tv({
  variants: {
    mark: {
      chosen: "data-selected:text-brand",
      // Tailwind writes an `aria-*` variant after `hover:` and `active:`, so the mark's words keep their green under
      // the pointer over an entry's own hover words.
      place: "aria-[current=page]:bg-bg-muted aria-[current=page]:text-brand",
    },
  },
});
