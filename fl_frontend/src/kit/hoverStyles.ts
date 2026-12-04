import { tv } from "./tv";

/** How a control answers the pointer, a press taking the same look, so a touch, which never hovers, still answers. */
export const hoverLook = tv({
  variants: {
    // React Aria's control keeps `data-pressed` while the overlay it opened stands; a plain anchor's `:hover` applies
    // only where the device can hover, and its `:active` a finger sets too.
    host: {
      aria: "",
      link: "",
      toggle: "group-data-hovered/toggle:bg-layer group-data-pressed/toggle:bg-layer",
    },
    // `layer` lays the one hover layer, 12 % of the control's words' colour, which shows on any ground; the four
    // underline answers serve a plain anchor alone.
    answer: {
      layer: "",
      full: "",
      words: "",
      line: "",
      underline: "",
      fullUnderline: "",
      bandUnderline: "",
      // `underline` alone would set the one decoration line and drop the strike.
      struckUnderline: "",
    },
  },
  compoundVariants: [
    { host: "aria", answer: ["layer", "full"], class: "data-hovered:bg-layer data-pressed:bg-layer" },
    { host: "aria", answer: ["full", "words"], class: "data-hovered:text-fg data-pressed:text-fg" },
    { host: "aria", answer: "line", class: "data-hovered:decoration-2 data-pressed:decoration-2" },
    { host: "link", answer: ["layer", "full"], class: "hover:bg-layer active:bg-layer" },
    { host: "link", answer: ["full", "words", "fullUnderline"], class: "hover:text-fg active:text-fg" },
    { host: "link", answer: "line", class: "hover:decoration-2 active:decoration-2" },
    { host: "link", answer: ["underline", "fullUnderline", "bandUnderline"], class: "hover:underline active:underline" },
    { host: "link", answer: "bandUnderline", class: "hover:text-on-brand active:text-on-brand" },
    {
      host: "link",
      answer: "struckUnderline",
      class: "hover:[text-decoration-line:underline_line-through] active:[text-decoration-line:underline_line-through]",
    },
  ],
  defaultVariants: { answer: "layer" },
});
