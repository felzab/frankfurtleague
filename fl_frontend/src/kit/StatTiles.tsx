import { textOf } from "@/core/copy";

import { BlockBox } from "./BlockBox";
import { cardSurface } from "./cardStyles";
import { Chip } from "./Chip";
import { Link } from "./Link";
import { RecordFigures } from "./RecordFigures";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { Route } from "next";
import type { ChipProps } from "./Chip";
import type { Counts } from "./RecordFigures";

/** One tile: what it counts over its value, a figure or, `words`, a short text set smaller, and a line under it. */
export type StatTile = {
  label: Copy;
  value: Words;
  /** The line under the value: its own words, or a club's three or four counts as its season's Tabelle draws them. */
  line?: Words | { counts: Counts };
  words?: true;
  href?: Route;
  /** The value's status, directly after it, as a squad row's „Nachnominiert“ after the club a pupil plays for. */
  chip?: ChipProps;
};

/**
 * The grids a page may lay its tiles in, each fixing how many it holds, so a page cannot hand a layout the wrong count;
 * both follow their column's width rather than the screen's, since the rail beside the column changes its width.
 */
type Layout =
  | { layout: "four"; items: readonly [StatTile, StatTile, StatTile, StatTile] }
  | { layout: "five"; items: readonly [StatTile, StatTile, StatTile, StatTile, StatTile] };

const tiles = tv({
  slots: {
    root: "grid gap-3",
    // Each tile takes three of the list's rows as its own, so tiles side by side set their values on one baseline and
    // stand one height.
    tile: "row-span-3 grid grid-rows-subgrid items-baseline gap-y-0.5 px-4 py-3",
    // One line inside its tile, set without the capitals' tracking so „Schiedsrichter“, the longest label, takes the
    // least room; never cut, since a label is what its value is read by, each layout's columns being wide enough.
    label: "text-xs font-medium whitespace-nowrap text-fg-muted uppercase",
    // A figure never breaks inside itself and is never cut, so no figure shows short of a digit.
    value: "font-numeric text-xl font-semibold whitespace-nowrap",
    line: "text-xs text-fg-muted",
    chipped: "flex flex-wrap items-center gap-x-2 gap-y-1",
  },
  variants: {
    layout: {
      four: { root: "grid-cols-2 @2xl:grid-cols-4" },
      // Five from the form column's full width, spelled as a figure, since a container query reads no variable; a fifth
      // of any narrower column would not hold the widest date or label inside the 12-px insets.
      five: { root: "grid-cols-2 @min-[47.5rem]:grid-cols-5", tile: "px-3" },
    },
    // Words wrap between themselves, a word longer than its tile at a hyphenation point, and only past that
    // anywhere, so a venue's name never runs over a narrow tile's edge.
    words: {
      true: { value: "text-base break-words hyphens-auto whitespace-normal" },
    },
    // The five's fifth tile runs across both columns, and takes its one place once the five stand in one row.
    wide: {
      true: { tile: "col-span-2 @min-[47.5rem]:col-span-1" },
    },
  },
});

function TileValue({ item }: { item: StatTile }) {
  if (item.href === undefined) return textOf(item.value);
  return (
    <Link
      href={item.href}
      placement="standalone"
      label={item.value}
    />
  );
}

/** A record's figures at a glance in a definition list, so a reader hears each label with its value. */
export function StatTiles({ layout, items }: Layout) {
  return (
    <BlockBox>
      <dl className={tiles({ layout }).root()}>
        {items.map((item, index) => {
          const slots = tiles({ layout, words: item.words, wide: layout === "five" && index === 4 });
          return (
            <div
              key={item.label}
              // On the card's own surface, read from its recipe, so a change to the card's fill moves the tiles with it.
              className={slots.tile({ class: cardSurface() })}>
              <dt className={slots.label()}>{item.label}</dt>
              <dd className={slots.value()}>
                {item.chip === undefined ? (
                  <TileValue item={item} />
                ) : (
                  // The chip on the value's line where both fit, else on the next, as a row's chip after a name: the
                  // value is never cut for it.
                  <span className={slots.chipped()}>
                    <TileValue item={item} />
                    <Chip {...item.chip} />
                  </span>
                )}
              </dd>
              {item.line !== undefined && (
                <dd className={slots.line()}>
                  {typeof item.line === "object" && "counts" in item.line ? <RecordFigures counts={item.line.counts} /> : textOf(item.line)}
                </dd>
              )}
            </div>
          );
        })}
      </dl>
    </BlockBox>
  );
}
