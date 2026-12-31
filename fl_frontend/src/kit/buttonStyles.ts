import { hoverLook } from "./hoverStyles";
import { tv } from "./tv";

/** The look of a button, kept apart from `Button` and `Link` so a server-rendered link and a client button read one recipe. */
export const buttonLook = tv({
  // The border colour is named on every variant: a border naming none takes its element's text colour.
  base: "inline-flex min-h-8 max-w-full shrink-0 cursor-pointer items-center justify-center gap-2 border py-1 text-center text-sm font-medium transition-colors duration-(--motion-state) data-disabled:cursor-default data-disabled:opacity-50 pointer-coarse:min-h-10",
  variants: {
    look: {
      primary: "border-transparent bg-brand-solid px-3.5 text-on-brand",
      // No fill of its own, the control edge alone, so it reads as one control on the page, a card and an overlay.
      secondary: "border-border-control bg-transparent px-3.5 text-fg",
      // The press that destroys, a question's own button: the red fill.
      danger: "border-transparent bg-danger-solid px-3.5 text-on-brand",
      // An act that destroys whose button opens the question asking first: the control edge with words in the danger
      // hue, the red fill kept for the press that destroys.
      dangerOutline: "border-border-control bg-transparent px-3.5 text-danger",
      // The quiet act beside or beneath a primary one: words alone.
      quiet: "border-transparent bg-transparent px-3.5 text-fg-muted",
      icon: "w-8 border-transparent bg-transparent text-fg pointer-coarse:w-10",
    },
    // The control that marks the state, as `hoverLook` reads it.
    host: {
      aria: "",
      link: "",
    },
    // A split button's two parts round their outer corners alone, the part opening its menu a square around its glyph.
    joined: {
      none: "rounded-lg",
      main: "shrink rounded-s-lg",
      menu: "w-8 rounded-e-lg px-0 pointer-coarse:w-10",
    },
    // A locked act dims and shows the arrow, as a read-only field does, since a press runs nothing; read from the recipe
    // rather than `aria-disabled:`, which React Aria sets on a busy button too.
    locked: {
      true: "cursor-default opacity-50",
      false: "",
    },
  },
  // Under the pointer every look but the quiet one lays the one hover layer over its fill, so the step shows on the
  // page, a card, a card's head and an overlay alike, and over a row's own layer.
  compoundVariants: [
    { look: ["primary", "secondary", "danger", "dangerOutline", "icon"], host: "aria", locked: false, class: hoverLook({ host: "aria" }) },
    { look: ["primary", "secondary", "icon"], host: "link", class: hoverLook({ host: "link" }) },
    // A quiet act is a button, so it takes no underline, which marks a link alone, and its words alone answer, taking
    // their full colour.
    { look: "quiet", host: "aria", locked: false, class: hoverLook({ host: "aria", answer: "words" }) },
    { look: "quiet", host: "link", class: hoverLook({ host: "link", answer: "words" }) },
  ],
  defaultVariants: { joined: "none", locked: false },
});

/**
 * The look of a button opening the question an act asks first: outlined danger for an act that destroys, since the
 * fill belongs to the question's own button that does the act.
 */
export function askingLook(tone: "danger" | "primary") {
  return tone === "danger" ? "dangerOutline" : "secondary";
}
