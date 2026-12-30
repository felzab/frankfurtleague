import { formatNumber } from "@/core/format";

import { Callout } from "./Callout";
import { cardSurface } from "./cardStyles";
import { ClassicPage, PageHead } from "./ClassicPage";
import { Contents } from "./Contents";
import { LandingSection } from "./LandingSection";
import { Run } from "./Link";
import { boxHead, SectionTitle } from "./Section";
import { checkpoint } from "./Timeline";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { ComponentProps, ReactElement } from "react";
import type { CalloutProps } from "./Callout";
import type { ProseText } from "./Link";

export type ProseBlock =
  | { kind: "paragraph"; text: ProseText }
  /** `ordered` where the text cites its points by number, as an agreement's clauses are. */
  | { kind: "list"; items: ReadonlyArray<ProseText>; ordered?: true }
  /** What a reader does in turn, each point numbered on one line, as a season's stages are. */
  | { kind: "steps"; items: ReadonlyArray<ProseText> }
  /** A kit part the page places, the `Table` with `prose` or `stack` or the `QuestionFolds`, so a text without one ships none of its client code. */
  | {
      kind: "placed";
      part: ReactElement;
      /** A `bare` table, whose hairlines reach the edges of a boxed section, under its head. */ flush?: true;
    }
  | { kind: "callout"; callout: CalloutProps };

export type ProseSection = {
  heading: Copy;
  blocks: ReadonlyArray<ProseBlock>;
  /** Heads the section as About heads its own, for a part standing on both, such as the questions. */
  eyebrow?: Copy;
};

const prose = tv({
  extend: checkpoint,
  slots: {
    // On paper the blocks stand in plain flow, since Chromium lays a grid's rows over each other where a page ends.
    text: "grid min-w-0 gap-6 text-base text-fg print:block",
    section: "grid gap-4 pt-6 first:pt-0 print:block print:*:mb-4",
    heading: "max-w-measure break-after-avoid text-xl font-semibold",
    paragraph: "max-w-measure",
    // On paper whole on one page, its blocks in plain flow as in the open text.
    box: "scroll-mt-6 break-inside-avoid print:mb-6",
    content: "gap-4 print:block print:*:mb-4 print:*:last:mb-0",
    flush: "-mx-4 -mt-4 border-b border-border last:-mb-4 last:border-b-0",
    list: "grid max-w-measure gap-2 ps-6 marker:text-fg-muted",
    steps: "max-w-measure",
    line: "relative grid break-inside-avoid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-4 pb-4 before:top-7 before:bottom-1 before:left-[calc(0.75rem-1px)] last:pb-0 last:before:hidden",
  },
  variants: {
    ordered: {
      true: { list: "list-decimal" },
      false: { list: "list-disc" },
    },
  },
});

function Block({ block }: { block: ProseBlock }) {
  const slots = prose();
  switch (block.kind) {
    case "paragraph":
      return (
        <p className={slots.paragraph()}>
          <Run text={block.text} />
        </p>
      );
    case "list": {
      const ordered = block.ordered === true;
      const List = ordered ? "ol" : "ul";
      return (
        <List className={slots.list({ ordered })}>
          {block.items.map((item, index) => (
            <li key={index}>
              <Run text={item} />
            </li>
          ))}
        </List>
      );
    }
    case "steps":
      return (
        <ol
          role="list"
          className={slots.steps()}>
          {block.items.map((item, index) => (
            <li
              key={index}
              className={slots.line()}>
              <span
                aria-hidden
                className={slots.point()}>
                {formatNumber(index + 1)}
              </span>
              <p>
                <Run text={item} />
              </p>
            </li>
          ))}
        </ol>
      );
    case "placed":
      return block.flush === true ? <div className={slots.flush()}>{block.part}</div> : block.part;
    case "callout":
      // In a box of the text's own size, so the measure counts the text's characters, as a paragraph's does.
      return (
        <div className={slots.paragraph()}>
          <Callout
            {...block.callout}
            size="text"
          />
        </div>
      );
  }
}

/**
 * Each section with the id a contents entry and an address's fragment reach it by, its umlauts written out as German
 * writes them without them, „Löschung“ as `loeschung`.
 */
function identified(sections: ReadonlyArray<ProseSection>) {
  const taken = new Set<string>();
  return sections.map((section) => {
    const base = section.heading
      .toLowerCase()
      .replaceAll("ä", "ae")
      .replaceAll("ö", "oe")
      .replaceAll("ü", "ue")
      .replaceAll("ß", "ss")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
    let id = base;
    for (let place = 2; taken.has(id); place += 1) id = `${base}-${String(place)}`;
    taken.add(id);
    return { ...section, id };
  });
}

function Text({ sections, boxed = false }: { sections: ReturnType<typeof identified>; boxed?: boolean }) {
  const slots = prose();
  return (
    <div className={slots.text()}>
      {sections.map(({ id, heading, eyebrow, blocks }) => {
        const body = blocks.map((block, place) => (
          <Block
            key={place}
            block={block}
          />
        ));
        if (eyebrow !== undefined)
          return (
            <div
              key={id}
              className={slots.section()}>
              <LandingSection
                anchor={id}
                eyebrow={eyebrow}
                title={heading}>
                {body}
              </LandingSection>
            </div>
          );
        if (boxed) {
          const box = boxHead({ ruled: true });
          return (
            <section
              key={id}
              id={id}
              className={cardSurface({ class: slots.box() })}>
              <div className={box.head()}>
                <SectionTitle text={heading} />
              </div>
              <div className={box.content({ class: slots.content() })}>{body}</div>
            </section>
          );
        }
        return (
          // Unnamed, so a long text's sections do not bury the page's own landmarks.
          <section
            key={id}
            id={id}
            className={slots.section()}>
            <h2 className={slots.heading()}>{heading}</h2>
            {body}
          </section>
        );
      })}
    </div>
  );
}

/** A text's sections, parted by space alone, each block of words at a line's measure and a table across the column. */
export function Prose({ sections }: { sections: ReadonlyArray<ProseSection> }) {
  return <Text sections={identified(sections)} />;
}

/**
 * A long text's page, its column of 43.5 rem past the 39.25-rem line of running text, since the retention table
 * takes its table form only from 42 rem of its box.
 */
export function ReadingPage({
  sections,
  boxed,
  ...head
}: {
  sections: ReadonlyArray<ProseSection>;
  /** Each section in a box of its own, for a text its reader works by and looks one thing up in, such as a guide. */
  boxed?: boolean;
} & ComponentProps<typeof PageHead>) {
  const text = identified(sections);
  return (
    <ClassicPage width="frame">
      <PageHead {...head} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,43.5rem)_minmax(0,1fr)] lg:gap-x-12 print:block">
        {/* The rail takes the second column's first row, so the text, placed after it, takes the first column's. */}
        <Contents entries={text.map(({ id, heading }) => ({ id, title: heading }))} />
        <Text
          sections={text}
          boxed={boxed}
        />
      </div>
    </ClassicPage>
  );
}
