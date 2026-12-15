import { textOf } from "@/core/copy";

import { Run } from "./Link";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { ProseText } from "./Link";

const box = tv({
  slots: {
    // `w-full`: a dialog's or a section's start-aligned grid would hold the box at its words' width, short of the frame.
    root: "grid w-full gap-1 rounded-lg px-4 py-3 text-sm wrap-anywhere text-fg",
    heading: "text-base font-semibold",
  },
  variants: {
    // The chip's opaque tint, so the box paints the same on the page, a card or a dialog, and its title and its
    // sentence are pairs the contrast rule measures.
    tone: {
      info: { root: "bg-info-tint", heading: "text-info" },
      warn: { root: "bg-warn-tint", heading: "text-warn" },
      danger: { root: "bg-danger-tint", heading: "text-danger" },
    },
    // Inside running text the box takes the text's size, and beside fields and rows the smaller size of their words.
    size: {
      small: {},
      text: { root: "text-base" },
    },
  },
  defaultVariants: { size: "small" },
});

export type CalloutProps = {
  tone: "info" | "warn" | "danger";
  /** A short head in the hue, where the sentence needs one, or the whole box where the head says all there is. */
  title?: Copy;
  /**
   * A sentence of the catalogue's, or a record's own text, shown as it was stored; or the catalogue's runs with links set
   * inside them, such as a mailbox a phone opens with a tap.
   */
  text?: Words | ProseText;
  size?: "small" | "text";
};

function Text({ text }: { text: NonNullable<CalloutProps["text"]> }) {
  if (typeof text === "string" || "record" in text) return textOf(text);
  return <Run text={text} />;
}

/** A consequence or a state, said in one visible box tinted in its status hue. */
export function Callout({ tone, title, text, size }: CalloutProps) {
  const { root, heading } = box({ tone, size });
  return (
    <div className={root()}>
      {title !== undefined && <p className={heading()}>{title}</p>}
      {text !== undefined && (
        <p>
          <Text text={text} />
        </p>
      )}
    </div>
  );
}
