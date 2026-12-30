"use client";

import { useEffect, useId, useState } from "react";

import { COPY } from "@/core/copy/shared";

import { cardSurface, smallCaps } from "./cardStyles";
import { Icon } from "./Icon";
import { Link } from "./Link";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";

type ContentsEntry = { id: string; title: Copy };

const contents = tv({
  slots: {
    // Beside the text from `lg`, sticking under the classic band while the text scrolls; a sticky grid item travels its
    // grid area, which is the text's height.
    rail: "sticky top-[calc(var(--classic-header)+2rem)] hidden gap-3 self-start lg:col-start-2 lg:row-start-1 lg:grid print:hidden",
    label: smallCaps(),
    // Over the text below `lg`: a native disclosure, which opens with no script and closes on an entry's press; its
    // summary holds no heading, which a summary would hide from some readers.
    fold: "lg:hidden print:hidden",
    details: cardSurface({ class: "group/fold" }),
    summary: "flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-medium [&::-webkit-details-marker]:hidden",
    chevron: "flex text-fg-muted transition-transform duration-(--motion-state) group-open/fold:rotate-180",
    folded: "border-t border-border p-4",
  },
});

/**
 * The section the reader is in: the last at the page's end, since a short last section never reaches the band, and a
 * section a link names marked at once and held while it stands where the jump left it.
 */
function useCurrentSection(entries: readonly ContentsEntry[]): string | undefined {
  const [current, setCurrent] = useState(entries[0]?.id);
  useEffect(() => {
    const sections = entries.map((entry) => document.getElementById(entry.id)).filter((section) => section !== null);
    const first = sections[0];
    if (first === undefined) return;
    const named = (hash: string) => sections.find((section) => `#${section.id}` === hash);
    let pinned = named(location.hash);
    const mark = () => {
      // Read on each scroll, since the band is taller from `lg`; a jump stops a section's own scroll margin short of it.
      const line = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
      const below = (section: Element) =>
        section.getBoundingClientRect().top - line - (Number.parseFloat(getComputedStyle(section).scrollMarginTop) || 0);
      const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
      // A pixel's leeway, for a top a jump leaves a fraction off the line.
      if (pinned !== undefined && !(Math.abs(below(pinned)) <= 1 || (end && below(pinned) > 0))) pinned = undefined;
      setCurrent((pinned ?? (end ? sections.at(-1) : sections.findLast((section) => below(section) <= 1)) ?? first).id);
    };
    const pin = (event: MouseEvent) => {
      const section = event.target instanceof Element ? named(event.target.closest("a")?.hash ?? "") : undefined;
      if (section === undefined) return;
      pinned = section;
      setCurrent(section.id);
      // Next leaves the page where it is on a link to the fragment the address already holds
      // (https://github.com/vercel/next.js/issues/88986); its own link prevents the default of the press it takes alone.
      if (event.defaultPrevented && location.hash === `#${section.id}`) section.scrollIntoView();
    };
    mark();
    addEventListener("scroll", mark, { passive: true });
    document.addEventListener("click", pin);
    return () => {
      removeEventListener("scroll", mark);
      document.removeEventListener("click", pin);
    };
  }, [entries]);
  return current;
}

function Entries({ entries, current }: { entries: readonly ContentsEntry[]; current: string | undefined }) {
  return (
    <ol role="list">
      {entries.map((entry) => (
        <li key={entry.id}>
          <Link
            href={`#${entry.id}`}
            placement="contents"
            label={entry.title}
            current={entry.id === current}
          />
        </li>
      ))}
    </ol>
  );
}

/**
 * Closes the fold inside an entry's press, before the jump, so the jump lands in the closed layout a reload draws,
 * and by a ref rather than a click handler, which would mark the disclosure as a control.
 */
function closeOnEntry(details: HTMLDetailsElement) {
  // Opening the fold from the address instead would move every page opened at a section by the list's height once the
  // script ran.
  const close = (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest("a") !== null) details.open = false;
  };
  details.addEventListener("click", close);
  return () => {
    details.removeEventListener("click", close);
  };
}

/** A reading page's contents list: a rail beside the text from `lg`, and one folded row over the text below it. */
export function Contents({ entries }: { entries: readonly ContentsEntry[] }) {
  const slots = contents();
  const labelId = useId();
  const current = useCurrentSection(entries);
  return (
    <>
      <nav
        aria-label={COPY.template.contents}
        className={slots.fold()}>
        <details
          ref={closeOnEntry}
          className={slots.details()}>
          <summary
            data-kit-focus="inset"
            className={slots.summary()}>
            {COPY.template.contents}
            <span className={slots.chevron()}>
              <Icon
                glyph="expand"
                size={16}
              />
            </span>
          </summary>
          <div className={slots.folded()}>
            <Entries
              entries={entries}
              current={current}
            />
          </div>
        </details>
      </nav>
      <nav
        aria-labelledby={labelId}
        className={slots.rail()}>
        <p
          id={labelId}
          className={slots.label()}>
          {COPY.template.contents}
        </p>
        <Entries
          entries={entries}
          current={current}
        />
      </nav>
    </>
  );
}
