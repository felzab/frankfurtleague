"use client";

import { headGround } from "./cardStyles";
import { StatusLine } from "./FieldParts";
import { tv } from "./tv";

import type { ReactNode } from "react";
import type { FormStatus } from "./useFormAction";

/**
 * The document holds the acts in the row's order at every width and the CSS alone turns them on a phone, while a
 * section's equal acts keep their reading order.
 */
const formFooter = tv({
  slots: {
    root: "flex items-center justify-end gap-3 max-lg:flex-col max-lg:items-stretch",
    lead: "grid min-w-0 flex-1 gap-1 text-sm text-fg-muted",
    acts: "flex gap-3",
  },
  variants: {
    place: {
      // A dialog's row and a page form's: the footer under the fields, in the dialog's or the column's own flow.
      row: { acts: "max-lg:flex-col-reverse" },
      // A box's strip, Konto's: under a hairline across the box, on the band a card's head stands on.
      strip: { root: `border-t border-border ${headGround()} px-4 py-3`, acts: "max-lg:flex-col-reverse" },
      // The strip ending an editor's section, out through the box's inset to its edges, and, standing first, up to the
      // rule above it, which then stands in for its own.
      section: {
        root: `-mx-4 -mb-4 justify-self-stretch rounded-b-lg border-t border-border first:-mt-4 first:border-t-0 ${headGround()} px-4 py-3`,
        acts: "max-lg:flex-col",
      },
      // The sign-in's column, whose one line under all of the page's acts holds the outcome, so the footer draws none.
      column: { root: "flex-col items-stretch justify-self-stretch", acts: "flex-col" },
    },
  },
});

type FooterPlace = "row" | "strip" | "section" | "column";

/** A form's footer, the main act last, which a container of fields places and a page never does. */
export function FormFooter({
  place = "row",
  status,
  note,
  children,
}: ({ place?: Exclude<FooterPlace, "column">; status: FormStatus } | { place: "column"; status?: never }) & {
  note?: ReactNode;
  children: ReactNode;
}) {
  const slots = formFooter({ place });
  const line = place !== "column" && (
    <StatusLine
      status={status ?? null}
      placement="row"
    />
  );
  return (
    <div className={slots.root()}>
      {note === undefined ? (
        line
      ) : (
        <div className={slots.lead()}>
          {note}
          {line}
        </div>
      )}
      <div className={slots.acts()}>{children}</div>
    </div>
  );
}
