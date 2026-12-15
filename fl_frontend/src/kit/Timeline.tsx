import { textOf } from "@/core/copy";

import { SpielList, spielTracks } from "./SpielRow";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { SpielRowProps } from "./SpielRow";

/** One match of a club. */
export type Checkpoint = {
  id: string;
  /** The match's number in the club's season, which a screen reader skips, the ordered list telling each place already. */
  point: Words;
  title: Copy;
  /** Its row under the title: every checkpoint's row stands on the line's one set of match columns. */
  spiel: SpielRowProps & { id: string };
  outcome: Outcome;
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
    // The container picking the rows' form, since a part handing columns on is never one; the gap is the rows' own, since
    // a subgrid's cells stretch where two differ.
    list: `${spielTracks()} @container grid grid-cols-[auto_var(--spiel-columns)] gap-x-3`,
    step: "group/checkpoint col-span-full grid grid-cols-subgrid pb-6 last:pb-0",
    // Down from under the point, through the gap, to the next point; the last checkpoint draws none. The margin and the
    // rows' gap part the points from their titles by 16 px.
    line: "relative me-1 flex items-start justify-center before:top-6 before:-bottom-6 before:left-[calc(50%-1px)] group-last/checkpoint:before:hidden",
    // The line hands its match columns through each checkpoint to its match's box, so every score and side stands at
    // one x down the line.
    body: "col-[2/-1] grid min-w-0 grid-cols-subgrid gap-x-3 gap-y-2 *:col-span-full",
    // As tall as the point, its line centred on the point's middle.
    title: "flex min-h-6 items-center text-sm font-semibold",
  },
});

/** A club's matches in their order along one dotted line, a checkpoint for each. */
export function Timeline({ label, items }: { label: Copy; items: readonly Checkpoint[] }) {
  const slots = timeline();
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
              aria-hidden
              className={slots.point({ outcome: item.outcome })}>
              {textOf(item.point)}
            </span>
          </div>
          <div className={slots.body()}>
            <div className={slots.title()}>{item.title}</div>
            <SpielList
              spiele={[item.spiel]}
              columns="outer"
            />
          </div>
        </li>
      ))}
    </ol>
  );
}
