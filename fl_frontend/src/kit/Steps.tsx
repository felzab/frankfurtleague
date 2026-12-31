import { formatNumber } from "@/core/format";

import { BlockBox } from "./BlockBox";
import { cardSurface, stacked } from "./cardStyles";
import { Link } from "./Link";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { Route } from "next";

/** One step: its title and its one paragraph; its number is its place in the list. */
type Step = { title: Copy; text: Copy };

/**
 * The band under the steps: an open window's deadline and the way to apply as the page's primary act, else the next
 * window's day and a secondary way on.
 */
type StepsBand = { open: boolean; sentence: Copy; act: { label: Copy; href: Route } };

const steps = tv({
  slots: {
    // Across, the steps share three rows, each step a subgrid of them, so a title running to two lines moves every
    // step's text down alike. Whole on one page of paper, or Chromium lays the band over what the page's end moved.
    list: "grid break-inside-avoid @2xl:grid-cols-4 @2xl:grid-rows-[auto_auto_1fr] @2xl:gap-4",
    step: `grid grid-cols-[2.5rem_minmax(0,1fr)] content-start gap-x-4 gap-y-2 ${stacked()} py-4 @2xl:row-span-3 @2xl:grid-cols-1 @2xl:grid-rows-subgrid @2xl:border-t-0 @2xl:border-l @2xl:px-6 @2xl:py-0 @2xl:first:border-l-0 @2xl:first:pl-0`,
    number:
      "row-span-2 flex size-10 items-center justify-center rounded-lg bg-brand-solid font-numeric text-base font-semibold text-on-brand @2xl:row-span-1",
    // A German compound wider than its step breaks at a syllable where the browser hyphenates German, and inside the
    // word where it does not, rather than running out of the step.
    title: "self-center text-base font-semibold break-words hyphens-auto @2xl:self-start",
    text: "col-start-2 text-sm text-fg-muted @2xl:col-start-1",
    // Narrower padding where only enlarged text makes it this narrow, so the act fits.
    band: `flex flex-wrap items-center justify-between gap-4 ${cardSurface()} px-6 py-4 @max-[11rem]:px-2`,
    sentence: "text-base",
  },
});

/** How a school joins: the numbered steps, then the band with the application window's state. */
export function Steps({ items, band }: { items: readonly Step[]; band: StepsBand }) {
  const slots = steps();
  return (
    <>
      <BlockBox>
        <ol
          role="list"
          className={slots.list()}>
          {items.map((item, index) => (
            <li
              key={item.title}
              className={slots.step()}>
              <span
                aria-hidden
                className={slots.number()}>
                {formatNumber(index + 1)}
              </span>
              <h3 className={slots.title()}>{item.title}</h3>
              <p className={slots.text()}>{item.text}</p>
            </li>
          ))}
        </ol>
      </BlockBox>
      <div className={slots.band()}>
        <p className={slots.sentence()}>{band.sentence}</p>
        <Link
          href={band.act.href}
          placement="button"
          look={band.open ? "primary" : "secondary"}
          label={band.act.label}
        />
      </div>
    </>
  );
}
