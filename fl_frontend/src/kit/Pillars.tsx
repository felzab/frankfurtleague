import { BlockBox } from "./BlockBox";
import { cardSurface } from "./cardStyles";
import { Icon } from "./Icon";
import { Link } from "./Link";
import { tv } from "./tv";

import type { Copy, TextLink } from "@/core/copy";
import type { IconName } from "./Icon";

type Pillar = { glyph: IconName; title: Copy; text: ReadonlyArray<Copy | TextLink> };

const pillars = tv({
  slots: {
    root: "grid gap-4 @2xl:grid-cols-3",
    card: `grid content-start gap-2 ${cardSurface()} p-6`,
    mark: "mb-1 flex size-10 items-center justify-center rounded-lg bg-bg-muted text-fg",
    title: "text-base font-semibold",
    text: "text-base text-fg-muted",
  },
});

/** What the league is for, in three cards. */
export function Pillars({ items }: { items: readonly [Pillar, Pillar, Pillar] }) {
  const slots = pillars();
  return (
    <BlockBox>
      <div className={slots.root()}>
        {items.map((item) => (
          <div
            key={item.title}
            className={slots.card()}>
            <span className={slots.mark()}>
              <Icon
                glyph={item.glyph}
                size={16}
              />
            </span>
            <h3 className={slots.title()}>{item.title}</h3>
            <p className={slots.text()}>
              {item.text.map((part) =>
                typeof part === "string" ? (
                  part
                ) : (
                  <Link
                    key={part.href}
                    href={part.href}
                    placement="text"
                    label={part.label}
                  />
                ),
              )}
            </p>
          </div>
        ))}
      </div>
    </BlockBox>
  );
}
