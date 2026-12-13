import { textOf } from "@/core/copy";

import { BlockBox } from "./BlockBox";
import { CardFold } from "./CardFold";
import { stacked } from "./cardStyles";
import { EmptyState } from "./EmptyState";
import { GroupHead } from "./GroupHead";
import { Table } from "./Table";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { ReactNode } from "react";
import type { EmptyStateProps } from "./EmptyState";
import type { TableProps } from "./Table";

/**
 * One folded card: its title, catalogue text or a club's name; how many it holds; `open` to start open; and its body, a
 * table, parts each under its head such as a line-up's pitch over its bench, or the sentence saying it holds none.
 */
export type FoldedCard = {
  title: Words;
  count?: number;
  open?: true;
} & ({ tables: readonly [TableProps] } | { parts: ReadonlyArray<{ head: Copy; content: ReactNode }> } | { empty: EmptyStateProps });

// Each card keeps its own height, so one opening leaves its neighbour folded to its head rather than stretched.
const folds = tv({ base: "grid", variants: { split: { true: "content-start items-start gap-6 @2xl:grid-cols-2" } } });

function FoldsBox({ count, children }: { count: number; children: ReactNode }) {
  return (
    <BlockBox>
      <div className={folds({ split: count > 1 })}>{children}</div>
    </BlockBox>
  );
}

const foldColumn = tv({ base: "grid gap-6" });

function bodyOf(card: FoldedCard): ReactNode {
  if ("empty" in card) return <EmptyState {...card.empty} />;
  if ("parts" in card) {
    return card.parts.map((part) => (
      <section
        key={part.head}
        className={stacked()}>
        <GroupHead text={part.head} />
        {part.content}
      </section>
    ));
  }
  return (
    <Table
      {...card.tables[0]}
      bare
    />
  );
}

/**
 * Bodies each folded behind its card's head, in a module of its own so a page folding nothing ships none of the fold's
 * client code.
 */
export function ReadFolds({ cards, column = false }: { cards: ReadonlyArray<FoldedCard>; column?: boolean }) {
  const folded = cards.map((card) => (
    <CardFold
      key={textOf(card.title)}
      title={card.title}
      {...(card.count === undefined ? {} : { count: card.count })}
      {...(card.open === undefined ? {} : { open: card.open })}>
      {bodyOf(card)}
    </CardFold>
  ));
  return column ? <div className={foldColumn()}>{folded}</div> : <FoldsBox count={cards.length}>{folded}</FoldsBox>;
}
