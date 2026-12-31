import { ClassicPage, classicTitle } from "./ClassicPage";
import { Link } from "./Link";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { Route } from "next";
import type { ReactElement, ReactNode } from "react";

type HeroAct = { label: Copy; href: Route };

/** The space between the landing's sections, the same on every page that places them. */
const sectionGap = tv({ base: "grid gap-12 lg:gap-16" });

const hero = tv({
  slots: {
    // From `lg` the words' row takes what the card adds beyond the text, so the lead and the acts stay under the title.
    // Where only enlarged text makes it this narrow, a word breaks at a syllable, or inside itself where the browser
    // finds none, rather than run out of the screen.
    root: "@container grid items-start gap-x-12 wrap-anywhere lg:grid-cols-[minmax(0,1fr)_25rem] lg:grid-rows-[auto_1fr] @max-[17rem]:*:hyphens-auto",
    title: classicTitle({ place: "landing", class: "pb-6 lg:col-start-1 lg:row-start-1" }),
    words: "grid content-start gap-6 pb-8 lg:col-start-1 lg:row-start-2 lg:pb-0",
    lead: "max-w-measure text-base text-fg-muted lg:text-xl",
    // Two of one width on a phone, whose thumb meets both alike.
    acts: "flex flex-wrap gap-3 *:flex-1 sm:*:flex-none",
    // From `lg` the card spans both rows, the taller of the two setting the hero's height, in a grid of one it fills.
    aside: "min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:grid lg:self-stretch",
    sections: sectionGap({ class: "pt-12 lg:col-span-2 lg:pt-16" }),
  },
});

/** The landing's sections on a page of their own, under its head, as far apart as on the landing. */
export function SectionStack({ children }: { children: ReactNode }) {
  return <div className={sectionGap()}>{children}</div>;
}

/**
 * The landing's template, whose split hero writes the page's one `h1`, its tagline, over the lead and its two ways on,
 * the season's card beside them, and the page's sections under it.
 */
export function LandingPage({
  title,
  lead,
  primary,
  secondary,
  aside,
  sections,
}: {
  /** The tagline, the page's one heading. */
  title: Copy;
  lead: Copy;
  /** The season, in every state. */
  primary: HeroAct;
  /** Applying while a window is open, the league's own page while none is. */
  secondary: HeroAct;
  /** The season's card. */
  aside: ReactElement;
  sections: ReactNode;
}) {
  const slots = hero();
  return (
    <ClassicPage width="frame">
      <div className={slots.root()}>
        <h1 className={slots.title()}>{title}</h1>
        <div className={slots.words()}>
          <p className={slots.lead()}>{lead}</p>
          <div className={slots.acts()}>
            <Link
              href={primary.href}
              placement="button"
              look="primary"
              label={primary.label}
            />
            <Link
              href={secondary.href}
              placement="button"
              look="secondary"
              label={secondary.label}
            />
          </div>
        </div>
        <div className={slots.aside()}>{aside}</div>
        <div className={slots.sections()}>{sections}</div>
      </div>
    </ClassicPage>
  );
}
