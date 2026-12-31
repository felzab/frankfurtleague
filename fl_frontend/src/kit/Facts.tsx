import { textOf } from "@/core/copy";

import { AddressWords, addressWords, isAddress } from "./AddressWords";
import { cardSurface, stacked } from "./cardStyles";
import { Icon } from "./Icon";
import { Link } from "./Link";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { Route } from "next";
import type { AddressText } from "./AddressWords";
import type { IconName } from "./Icon";

/** One fact, a value the record does not hold shown as `COPY.shared.noValue`, so that a record's block keeps one shape. */
export type Fact = {
  label: Copy;
  /** A small muted glyph before the label. */
  glyph?: IconName;
} & (
  | {
      /** An address its page marks as one wraps after its „@“, as a row's name does. */
      value: Words | AddressText;
      /** Figures, set in Inter with columns that line up. */ figures?: boolean;
      link?: never;
    }
  /** A page of the site or another site's address; `Link` opens another site's in a new tab, leaving the site's page in place. */
  | { link: { href: Route; label: Words }; value?: never; figures?: never }
);

const facts = tv({
  slots: {
    list: "",
    // `content-start`: a pair beside one whose value wraps is stretched to its height, and would spread its label and
    // value apart down the cell, so the two lines stay together at its top, level with the neighbour's.
    row: "grid content-start gap-0.5",
    term: "flex items-center gap-1.5 text-xs text-fg-muted",
    detail: "font-medium wrap-anywhere whitespace-pre-line",
  },
  variants: {
    look: {
      // Two pairs a row from 32 rem of the block's own width, the content width of the kit's form dialog, the narrowest
      // box a pair row was drawn in.
      boxed: {
        list: `overflow-hidden ${cardSurface()} @lg:grid @lg:grid-cols-2`,
        // The second pair shares the first one's row, so it draws no hairline above it, and an odd last pair takes the
        // row's whole width, so that no empty cell stands beside it.
        row: `${stacked()} px-3 py-2 @lg:odd:not-last:border-e @lg:odd:last:col-span-2 @lg:nth-2:border-t-0`,
      },
      // Inside a card or a pop-up, two pairs a row at every width, an odd last pair taking the whole row so that its value
      // never wraps in half a phone's column beside nothing; one a row where only enlarged text makes the box this narrow.
      free: {
        list: "grid grid-cols-2 gap-x-4 gap-y-3 @max-[11rem]:flex @max-[11rem]:flex-col",
        row: "min-w-0 odd:last:col-span-2",
      },
    },
    figures: {
      true: { detail: "font-numeric" },
    },
    address: {
      true: { detail: addressWords() },
    },
  },
});

/** A record's data, read rather than edited, in the one block that pairs a label with a value. */
export function Facts({ facts: rows, look = "boxed" }: { facts: ReadonlyArray<Fact>; look?: "boxed" | "free" }) {
  const { list } = facts({ look });
  return (
    // `w-full`: a Section's or an AccountBox's grid starts its children, which would shrink the block to its content.
    <div className="@container grid w-full text-sm">
      <dl className={list()}>
        {rows.map((fact, index) => {
          const address = fact.value !== undefined && isAddress(fact.value);
          const { row, term, detail } = facts({ look, figures: fact.figures === true, address });
          return (
            <div
              // The rows are fixed for one record, and two may share a label, so their place is their identity.
              key={index}
              className={row()}>
              <dt className={term()}>
                {fact.glyph !== undefined && (
                  <Icon
                    glyph={fact.glyph}
                    size={16}
                  />
                )}
                {fact.label}
              </dt>
              <dd className={detail()}>
                {fact.value !== undefined ? (
                  isAddress(fact.value) ? (
                    <AddressWords address={textOf(fact.value)} />
                  ) : (
                    textOf(fact.value)
                  )
                ) : (
                  <Link
                    href={fact.link.href}
                    placement="standalone"
                    label={fact.link.label}
                  />
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
