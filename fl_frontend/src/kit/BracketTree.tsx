import { useId } from "react";

import { COPY } from "@/core/copy/shared";
import { SERVER_COPY } from "@/core/serverCopy";

import { BlockBox } from "./BlockBox";
import { BracketCard } from "./BracketCard";
import { smallCaps } from "./cardStyles";
import { TargetMark } from "./TargetMark";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { ComponentProps, ReactNode } from "react";

export type BracketSpiel = Omit<ComponentProps<typeof BracketCard>, "eighth"> & { id: string };

/** One round, its matches in the bracket's order, so a match stands under the two that feed it. */
export type BracketRound = { id: string; label: Copy; spiele: ReadonlyArray<BracketSpiel> };

/** How many matches the first round holds, and so how many columns the tree has: the draw allows 2 to 16 qualifiers. */
type Width = 1 | 2 | 4 | 8;

const isWidth = (count: number) => count === 1 || count === 2 || count === 4 || count === 8;
const key = (count: Width) => String(count) as `${Width}`;

const tree = tv({
  slots: {
    // The least column is the narrow card's width, so eight first-round cards scroll in a box under 40 rem and fit a
    // wide one; positioned, so the cards' screen-reader text stays inside the scroller rather than widening the page.
    root: "relative overflow-x-auto [--bracket-column:var(--container-bracket-narrow)] [--bracket-gap:2rem] [--bracket-head:2rem] [--bracket-third-bus:0.875rem] [--bracket-third-inset:1.5rem] @2xl:[--bracket-gap:3rem]",
    round: "",
    // The round's name on a line of its own over its cards, centred, where no line feeding a round of two or more
    // cards runs, and in the path of the one line into a lone card, which ends on it.
    head: smallCaps({ class: "flex h-(--bracket-head) items-center justify-center" }),
    row: "grid",
    cell: "flex justify-center",
    // One column wide whatever its match spans, so every card is one size, the narrow card as wide as its token alone
    // so that four across fit a 360-px phone inside the page's gutters, and eight a 40-rem box.
    card: "max-w-bracket-narrow",
    gap: "block h-(--bracket-gap)",
    feed: "relative h-(--bracket-gap)",
    // From each card of a pair down, across between them, and down to the match they feed.
    feedJoin: "absolute inset-x-1/4 top-0 h-1/2 border-x border-b border-border-control",
    feedStem: "absolute bottom-0 left-1/2 h-1/2 border-l border-border-control",
    // The Finale's lines past the third place's row, from the semi-finals' centres.
    finalLeft: "absolute top-0 bottom-[calc(var(--bracket-gap)/2)] left-1/4 border-l border-border-control",
    finalRight: "absolute top-0 right-1/4 bottom-[calc(var(--bracket-gap)/2)] border-r border-border-control",
    finalBus: "absolute inset-x-1/4 bottom-[calc(var(--bracket-gap)/2)] border-t border-border-control",
    finalStem: "absolute bottom-0 left-1/2 h-[calc(var(--bracket-gap)/2)] border-l border-border-control",
    thirdLeft:
      "absolute top-0 left-[calc(25%+var(--bracket-third-inset))] h-[calc(var(--bracket-gap)-var(--bracket-third-bus))] border-l border-dashed border-border-control",
    thirdRight:
      "absolute top-0 right-[calc(25%+var(--bracket-third-inset))] h-[calc(var(--bracket-gap)-var(--bracket-third-bus))] border-r border-dashed border-border-control",
    thirdBus:
      "absolute inset-x-[calc(25%+var(--bracket-third-inset))] top-[calc(var(--bracket-gap)-var(--bracket-third-bus))] border-t border-dashed border-border-control",
    thirdStem:
      "absolute top-[calc(var(--bracket-gap)-var(--bracket-third-bus))] left-1/2 h-(--bracket-third-bus) border-l border-dashed border-border-control",
  },
  variants: {
    // Static class names, one per width, since Tailwind reads the source for whole names.
    columns: {
      // The wide card's width from a 42-rem box, where the card draws its wide form.
      "1": { row: "grid-cols-1", round: "min-w-(--bracket-column)", card: "@2xl:max-w-bracket @2xl:px-2" },
      "2": { row: "grid-cols-2", round: "min-w-[calc(2*var(--bracket-column))]", card: "@2xl:max-w-bracket @2xl:px-2" },
      "4": { row: "grid-cols-4", round: "min-w-[calc(4*var(--bracket-column))]", card: "@2xl:max-w-bracket @2xl:px-2" },
      // Scrolling under 40 rem, so each name holds the box's left edge on the page's ground over the lines it crosses.
      "8": {
        row: "grid-cols-8",
        round: "min-w-[calc(8*var(--bracket-column))]",
        head: "@max-[40rem]:sticky @max-[40rem]:left-0 @max-[40rem]:z-1 @max-[40rem]:w-fit @max-[40rem]:bg-bg @max-[40rem]:px-1.5",
      },
    },
    // How many of the first round's columns a match takes, its card one column of them.
    span: {
      "1": { cell: "col-span-1", card: "w-full", feed: "col-span-1" },
      "2": { cell: "col-span-2", card: "w-1/2", feed: "col-span-2" },
      "4": { cell: "col-span-4", card: "w-1/4", feed: "col-span-4" },
      "8": { cell: "col-span-8", card: "w-1/8", feed: "col-span-8" },
    },
    // A card fed from the round above, off the row's centre: its feeding line runs on past the name's line to its top.
    fed: {
      true: {
        cell: "relative before:absolute before:bottom-full before:left-1/2 before:h-(--bracket-head) before:border-l before:border-border-control",
      },
      // A lone card's too where the tree scrolls, since the name then stands at the box's edge, out of the line's path.
      scrolling: {
        cell: "@max-[40rem]:relative @max-[40rem]:before:absolute @max-[40rem]:before:bottom-full @max-[40rem]:before:left-1/2 @max-[40rem]:before:h-(--bracket-head) @max-[40rem]:before:border-l @max-[40rem]:before:border-border-control",
      },
    },
    dashed: { true: "" },
  },
  compoundVariants: [{ fed: "scrolling", dashed: true, class: { cell: "@max-[40rem]:before:border-dashed" } }],
});

/** One round, its heading naming the list too, so that the round's name has one source. */
function Row({
  label,
  spiele,
  width,
  fed,
  dashed = false,
}: {
  label: Copy;
  spiele: ReadonlyArray<BracketSpiel>;
  width: Width;
  fed: boolean;
  /** The feeding line is the third place's, dashed as the rest of it. */
  dashed?: boolean;
}) {
  const name = useId();
  const span = width / spiele.length;
  if (!isWidth(span)) return null;
  const { head, row, cell, card } = tree({
    columns: key(width),
    span: key(span),
    fed: fed && (spiele.length > 1 || (width === 8 && "scrolling")),
    dashed,
  });
  return (
    <>
      <h2
        id={name}
        className={head()}>
        {label}
      </h2>
      <ol
        role="list"
        aria-labelledby={name}
        className={row()}>
        {spiele.map(({ id, ...spiel }) => (
          <li
            key={id}
            className={cell()}>
            <div className={card()}>
              <BracketCard
                {...spiel}
                eighth={width === 8}
              />
            </div>
          </li>
        ))}
      </ol>
    </>
  );
}

/** The solid lines from each pair of a round down to the match they feed. */
function Feeds({ into, width }: { into: number; width: Width }) {
  const span = width / into;
  if (!isWidth(span)) return null;
  const { row, feed, feedJoin, feedStem } = tree({ columns: key(width), span: key(span) });
  return (
    <div
      aria-hidden
      className={row()}>
      {Array.from({ length: into }, (_, index) => (
        <span
          key={index}
          className={feed()}>
          <span className={feedJoin()} />
          <span className={feedStem()} />
        </span>
      ))}
    </div>
  );
}

/**
 * The row for third place between the semi-finals and the Finale, whose solid lines run down past it while its own
 * dashed lines meet on a bus just above its card.
 */
function Platz3({ children }: { children: ReactNode }) {
  const style = tree();
  return (
    <div className="relative">
      <span
        aria-hidden
        className={style.gap()}
      />
      {children}
      <span
        aria-hidden
        className={style.gap()}
      />
      <span aria-hidden>
        <span className={style.finalLeft()} />
        <span className={style.finalRight()} />
        <span className={style.finalBus()} />
        <span className={style.finalStem()} />
        <span className={style.thirdLeft()} />
        <span className={style.thirdRight()} />
        <span className={style.thirdBus()} />
        <span className={style.thirdStem()} />
      </span>
    </div>
  );
}

/** The K.-o.-Baum, upright, scrolling sideways inside its box where the first round is wider than the box. */
export function BracketTree({ rounds, third }: { rounds: readonly [BracketRound, ...BracketRound[]]; third?: BracketSpiel }) {
  const width = rounds[0].spiele.length;
  if (!isWidth(width)) return null;
  // The Finale's index: the third place stands between the round before it, the semi-finals, and it.
  const finale = rounds.length - 1;
  const anchored = [...rounds.flatMap((round) => round.spiele), ...(third === undefined ? [] : [third])].some(
    (spiel) => spiel.anchor !== undefined,
  );
  const style = tree({ columns: key(width) });
  return (
    <BlockBox>
      <section
        aria-label={COPY.shared.kOBaum}
        className={style.root()}>
        {anchored && <TargetMark />}
        {rounds.map((round, index) => (
          <div
            key={round.id}
            className={style.round()}>
            {index > 0 &&
              (third !== undefined && index === finale ? (
                <Platz3>
                  <Row
                    label={SERVER_COPY.saison.platz3}
                    spiele={[third]}
                    width={width}
                    fed
                    dashed
                  />
                </Platz3>
              ) : (
                <Feeds
                  into={round.spiele.length}
                  width={width}
                />
              ))}
            <Row
              label={round.label}
              spiele={round.spiele}
              width={width}
              fed={index > 0}
            />
          </div>
        ))}
      </section>
    </BlockBox>
  );
}
