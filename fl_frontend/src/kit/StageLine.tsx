import { Icon } from "./Icon";
import { Link } from "./Link";
import { StageFold, StageFolds } from "./StageFold";
import { checkpoint } from "./Timeline";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { Route } from "next";
import type { ReactNode } from "react";

export type Stage = {
  id: string;
  state: "done" | "now" | "coming";
  title: Copy;
  /** Its dates. */
  detail?: Words;
  /** Its state in a word, which a screen reader hears in place of the point it is hidden from. */
  status?: Copy;
  card: {
    body: ReactNode;
    /** The pages showing the stage in full, at the card's foot. */
    links?: ReadonlyArray<{ href: Route; label: Copy }>;
  };
};

const line = tv({
  extend: checkpoint,
  slots: {
    list: "max-w-160 lg:mx-auto lg:w-full lg:max-w-5xl",
    stage: "group/stage grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 pb-2 last:pb-0 lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:pb-3",
    // The point stands in the middle of a stage's 40-px row, and the line runs from under it to the next point.
    line: "relative pt-2 before:top-8 before:-bottom-4 before:left-[calc(50%-1px)] group-last/stage:before:hidden lg:col-start-2 lg:row-start-1 lg:before:-bottom-5",
    body: "grid min-w-0 grid-cols-[minmax(0,1fr)] lg:col-start-3 lg:row-start-1 lg:group-odd/stage:col-start-1",
    dot: "size-2 rounded-full bg-bg",
    // Each link fills the line's 40 px, so the whole line answers a finger.
    foot: "flex flex-wrap gap-x-4 border-t border-border px-4 text-sm *:flex *:min-h-10 *:items-center first:border-t-0",
  },
  variants: {
    state: {
      done: { point: "text-brand", line: "before:border-solid before:border-brand" },
      // Isolated, so the halo behind the point still stands above the page.
      now: {
        point: "bg-brand before:absolute before:-inset-1.5 before:-z-10 before:rounded-full before:bg-brand/28",
        line: "isolate",
      },
      coming: { point: "border-border-control" },
    },
  },
});

/**
 * A season's stages down one line, which from `lg` runs down the middle with the stages alternating beside it, the
 * stage `open` names open on load.
 */
export function StageLine({ label, stages, open }: { label: Copy; stages: readonly Stage[]; open: string | undefined }) {
  return (
    <StageFolds open={open}>
      <ol
        role="list"
        aria-label={label}
        className={line().list()}>
        {stages.map(({ id, state, title, detail, status, card }) => {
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
                <StageFold
                  id={id}
                  title={title}
                  detail={detail}
                  status={status}
                  coming={state === "coming"}>
                  {card.body}
                  {card.links !== undefined && (
                    <div className={slots.foot()}>
                      {card.links.map((link) => (
                        <Link
                          key={link.href}
                          href={link.href}
                          placement="standalone"
                          label={link.label}
                        />
                      ))}
                    </div>
                  )}
                </StageFold>
              </div>
            </li>
          );
        })}
      </ol>
    </StageFolds>
  );
}
