import { textOf } from "@/core/copy";

import { Icon } from "./Icon";
import { Link } from "./Link";
import { StageFold } from "./StageFold";
import { checkpoint } from "./Timeline";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { Route } from "next";
import type { ReactNode } from "react";
import type { ChipProps } from "./Chip";

export type Stage = {
  id: string;
  state: "done" | "now" | "coming";
  title: Copy;
  /** Its dates. */
  detail?: Words;
  /** What the stage opens to; absent where its row already says all it holds. */
  card?: {
    chip?: ChipProps;
    /** The body states the stage's dates, so the open card's head leaves them out. */
    dated?: true;
    body: ReactNode;
    /** The pages showing the stage in full, at the card's foot. */
    links?: ReadonlyArray<{ href: Route; label: Copy }>;
  };
};

const line = tv({
  extend: checkpoint,
  slots: {
    // Every track holding words or a card shrinks to its room, so none is wider than its side of the line: one column
    // after the line below `lg`, and from it one on each side.
    list: "max-w-160 lg:mx-auto lg:w-full lg:max-w-5xl",
    stage:
      "group/stage grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 pb-2 last:pb-0 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:gap-x-6 lg:pb-3",
    // The point stands in the middle of a closed stage's 40-px row, and the line runs from under it to the next point.
    line: "relative pt-2 before:top-8 before:-bottom-4 before:left-[calc(50%-1px)] group-last/stage:before:hidden lg:col-start-2 lg:row-start-1 lg:before:-bottom-5",
    // The list's order is the reading order; the first stage stands left of the line.
    body: "grid min-w-0 grid-cols-[minmax(0,1fr)] lg:col-start-3 lg:row-start-1 lg:group-odd/stage:col-start-1",
    row: "flex min-h-10 flex-wrap content-center items-baseline gap-x-2 lg:group-odd/stage:justify-end",
    title: "text-sm font-semibold",
    detail: "font-numeric text-xs text-fg-muted",
    dot: "size-2 rounded-full bg-bg",
    foot: "flex flex-wrap gap-2 border-t border-border px-4 py-3",
  },
  variants: {
    state: {
      done: { point: "text-brand", line: "before:border-solid before:border-brand" },
      // A 4-px halo around the point, behind it and, the line's box isolated, above the page.
      now: {
        point: "bg-brand before:absolute before:-inset-1.5 before:-z-10 before:rounded-full before:bg-brand/28",
        line: "isolate",
      },
      coming: { point: "border-border-control", title: "font-medium text-fg-muted" },
    },
  },
});

/**
 * A season's stages down one line, which from `lg` runs down the middle with the stages alternating beside it. Open on
 * load is the stage marked now, the next one holding a card where it holds none, or the last once every stage is done.
 */
export function StageLine({ label, stages }: { label: Copy; stages: readonly Stage[] }) {
  const now = stages.findIndex((stage) => stage.state === "now");
  const opened = now === -1 ? stages.at(-1) : stages.slice(now).find((stage) => stage.card !== undefined);
  return (
    <ol
      aria-label={label}
      className={line().list()}>
      {stages.map((stage) => {
        const { id, state, title, detail, card } = stage;
        const slots = line({ state });
        return (
          <li
            key={id}
            aria-current={state === "now" ? "step" : undefined}
            className={slots.stage()}>
            <div className={slots.line()}>
              <span className={slots.point()}>
                {state === "done" && (
                  <Icon
                    glyph="check"
                    size={12}
                  />
                )}
                {state === "now" && <span className={slots.dot()} />}
              </span>
            </div>
            <div className={slots.body()}>
              {card === undefined ? (
                <div className={slots.row()}>
                  <span className={slots.title()}>{title}</span>
                  {detail !== undefined && <span className={slots.detail()}>{textOf(detail)}</span>}
                </div>
              ) : (
                <StageFold
                  title={title}
                  detail={detail}
                  chip={card.chip}
                  dated={card.dated}
                  coming={state === "coming"}
                  open={stage === opened}>
                  {card.body}
                  {card.links !== undefined && (
                    <div className={slots.foot()}>
                      {card.links.map((link) => (
                        <Link
                          key={link.href}
                          href={link.href}
                          placement="button"
                          look="secondary"
                          label={link.label}
                        />
                      ))}
                    </div>
                  )}
                </StageFold>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
