import { useId } from "react";

import { textOf } from "@/core/copy";

import { cardSurface, rowHeight, stacked } from "./cardStyles";
import { FieldStack } from "./FieldStack";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { ReactNode } from "react";

const sectionTitle = tv({
  base: "text-base font-semibold",
  variants: { tone: { danger: "text-danger" } },
});

/** A section's title, one step under the page's; a danger box's title takes the danger hue its edge takes. */
export function SectionTitle({ id, text, tone }: { id?: string; text: Words; tone?: "danger" }) {
  return (
    <h2
      id={id}
      className={sectionTitle({ tone })}>
      {textOf(text)}
    </h2>
  );
}

/** The edge of a box holding acts that destroy or retire: the danger hue in place of the hairline. */
export const dangerEdge = tv({ base: "border-danger" });

/**
 * The head of a form's box, its title and the line under it, then, `ruled` where content follows, a hairline touching
 * both of the box's edges.
 */
export const boxHead = tv({
  slots: {
    head: "grid gap-1 p-4",
    description: "text-sm text-fg-muted",
    content: "grid p-4",
  },
  variants: {
    ruled: { true: { head: "border-b border-border" } },
  },
});

/** The muted lines under an editor's title, over its first box: the Vorschau and the lock line. */
export const editorHead = tv({ base: "grid gap-1 text-sm text-fg-muted" });

/**
 * The lock line's place, one line tall whatever it holds, so the first box stands at one place on every editor; its
 * words fit a 360-px phone, and take further lines there under enlarged text.
 */
export const lockSlot = tv({ base: "h-5 truncate @max-[17rem]:h-auto @max-[17rem]:min-h-5 @max-[17rem]:whitespace-normal" });

/**
 * A hairline across the box's whole width between two parts of a section that one title holds, such as a match's
 * score and its Sonderereignis.
 */
export function SectionRule() {
  return <hr className="-mx-4 justify-self-stretch border-t border-border" />;
}

/** One flat row of an editor's danger box. */
export const dangerRow = tv({ base: `flex ${rowHeight()} flex-wrap items-center gap-3 px-4 py-2 ${stacked()}` });

/**
 * A form's or a settings page's group of fields under its title; an editor's danger box is one too, the one place its
 * irreversible and retiring acts stand.
 */
export function Section({
  title,
  description,
  isGroup = false,
  danger,
  list,
  children,
}: {
  title: Copy;
  /** What the box asks for, where its title alone leaves somebody new to it guessing: one muted sentence under it. */
  description?: Copy;
  /** Its fields carry another section's labels, so a screen reader says the title before each, as a `FieldGroup`'s name. */
  isGroup?: boolean;
  /** An editor's irreversible and retiring acts, one row each, filling the box's width. */
  danger?: ReactNode;
  /**
   * A list whose own hairlines reach the box's edges, such as a list of records, filling the box's width under the rule
   * where `children` stand in the box's padding.
   */
  list?: ReactNode;
  children?: ReactNode;
}) {
  const titleId = useId();
  const slots = boxHead({ ruled: children !== undefined || danger !== undefined || list !== undefined });
  return (
    <section
      className={cardSurface({ class: danger === undefined ? "grid" : `grid ${dangerEdge()}` })}
      {...(isGroup ? { role: "group", "aria-labelledby": titleId } : {})}>
      <div className={slots.head()}>
        <SectionTitle
          id={isGroup ? titleId : undefined}
          text={title}
          {...(danger === undefined ? {} : { tone: "danger" })}
        />
        {description !== undefined && <p className={slots.description()}>{description}</p>}
      </div>
      {list !== undefined && <div className={children === undefined ? "grid" : "grid border-b border-border"}>{list}</div>}
      {children !== undefined && (
        <div className={slots.content()}>
          <FieldStack>{children}</FieldStack>
        </div>
      )}
      {danger !== undefined && <div className="grid">{danger}</div>}
    </section>
  );
}
