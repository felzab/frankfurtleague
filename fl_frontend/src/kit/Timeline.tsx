import { textOf } from "@/core/copy";

import { SpielList, spielTracks } from "./SpielRow";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { SpielRowProps } from "./SpielRow";

export type Checkpoint = {
  id: string;
  point: Words;
  /**
   * The point counts the checkpoints, as a club's matches are numbered, so a screen reader skips it, the ordered list
   * telling each place already.
   */
  counts?: true;
  title: Copy;
  /** A club's match, its row under the title: every checkpoint's row stands on the line's one set of match columns. */
  spiel?: SpielRowProps & { id: string };
  outcome?: Outcome;
};

/** How a match went for a club, or `none` while nothing is scored, such as an undecided or called-off match. */
export type Outcome = "won" | "drawn" | "lost" | "none";

/** The point and the line every line of checkpoints draws, each block placing the line, a `before:` box, by its own geometry. */
export const checkpoint = tv({
  slots: {
    point:
      "relative flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-brand bg-bg px-1 font-numeric text-xs font-semibold text-fg",
    line: "before:absolute before:border-l-2 before:border-dotted before:border-border-control",
  },
  variants: {
    // A club's match in the colours its S, U and N carry in the Tabelle, so a glance down the points reads the run of
    // results.
    outcome: {
      won: { point: "border-success text-success" },
      drawn: { point: "border-warn text-warn" },
      lost: { point: "border-danger text-danger" },
      none: { point: "border-border-control text-fg-muted" },
    },
  },
});

const timeline = tv({
  extend: checkpoint,
  slots: {
    // The points' column is as wide as the widest point, so every title of the line stands at one edge.
    list: "grid grid-cols-[auto_minmax(0,1fr)] gap-x-4",
    step: "group/checkpoint col-span-full grid grid-cols-subgrid pb-6 last:pb-0",
    // Down from under the point, through the gap, to the next point; the last checkpoint draws none.
    line: "relative flex items-start justify-center before:top-6 before:-bottom-6 before:left-[calc(50%-1px)] group-last/checkpoint:before:hidden",
    body: "grid min-w-0 gap-2",
    // As tall as the point, its line centred on the point's middle.
    title: "flex min-h-6 items-center text-sm font-semibold",
  },
  variants: {
    // The line hands its match columns through each checkpoint to its match's box, so every score and side stands at
    // one x down the line.
    spiele: {
      true: {
        // The line is the container picking the rows' form, since a part handing columns on is never one, so a match's
        // box takes the one-line row from 39.5 rem; the gap is the rows' own, since a subgrid's cells stretch where two differ.
        list: `${spielTracks()} @container grid-cols-[auto_var(--spiel-columns)] gap-x-3`,
        // With the rows' gap, keeps the line's 16 px from the points to their titles.
        line: "me-1",
        body: "col-[2/-1] grid-cols-subgrid gap-x-3 *:col-span-full",
      },
    },
  },
});

/** Things in their order along one dotted line, a checkpoint for each. */
export function Timeline({ label, items }: { label: Copy; items: readonly Checkpoint[] }) {
  const slots = timeline({ spiele: items.some((item) => item.spiel !== undefined) });
  return (
    <ol
      aria-label={label}
      className={slots.list()}>
      {items.map((item) => (
        <li
          key={item.id}
          className={slots.step()}>
          <div className={slots.line()}>
            <span
              aria-hidden={item.counts}
              className={slots.point({ outcome: item.outcome })}>
              {textOf(item.point)}
            </span>
          </div>
          <div className={slots.body()}>
            <div className={slots.title()}>{item.title}</div>
            {item.spiel !== undefined && (
              <SpielList
                spiele={[item.spiel]}
                columns="outer"
              />
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
