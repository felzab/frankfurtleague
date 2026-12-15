"use client";

import { useEffect, useRef, useState } from "react";

import { Button as AriaButton } from "react-aria-components/Button";
import { DialogTrigger } from "react-aria-components/Dialog";
import { Header, ListBox, ListBoxItem, ListBoxSection } from "react-aria-components/ListBox";
import { Popover } from "react-aria-components/Popover";
import { Text } from "react-aria-components/Text";

import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { formatNumber } from "@/core/format";

import { Button } from "./Button";
import { smallCaps } from "./cardStyles";
import { Icon } from "./Icon";
import { menuPopover } from "./menuStyles";
import { markLook, PupilDisc } from "./Pitch";
import { RolleMark } from "./RolleMark";
import { SheetFrame } from "./Sheet";
import { Tooltip } from "./Tooltip";
import { tv } from "./tv";
import { useDesktop } from "./useDesktop";
import { useOpenUntilHidden } from "./useOpenUntilHidden";

import type { Copy, Words } from "@/core/copy";
import type { ReactNode, RefObject } from "react";
import type { PressEvent } from "react-aria-components/Button";
import type { RolleMarkProps } from "./RolleMark";

const spotList = tv({
  slots: {
    head: "flex shrink-0 items-center gap-3 border-b border-border px-4",
    // The keys' way up stops a row below its group's head, which would cover it.
    list: "min-h-0 scroll-pt-8 overflow-y-auto px-2",
    // Kept at the list's top while its rows scroll.
    groupHead: smallCaps({ class: "sticky top-0 z-10 flex h-8 items-center justify-between bg-bg-overlay px-2" }),
    row: "flex cursor-pointer items-center gap-3 rounded-md px-2 text-fg",
    words: "grid min-w-0 flex-1 gap-0.5",
    // A long name takes a second line rather than be cut, since the list is where a pupil is told from another.
    name: "flex min-w-0 items-center gap-2 leading-tight font-medium",
    line: "text-xs text-fg-muted",
  },
  variants: {
    size: {
      desktop: {
        head: "min-h-12 py-2 text-sm",
        list: "pb-2",
        row: "min-h-12 py-1 text-sm",
      },
      phone: {
        head: "min-h-14 pb-2 text-base",
        // Scrolls once the sheet stands whole, and hands a swipe past its top to the sheet, as React Aria's own example does.
        list: "overflow-hidden overscroll-auto pb-[calc(1rem+var(--sheet-scroll-padding-y))] group-data-expanded/sheet:overflow-y-auto",
        row: "min-h-14 py-1.5 text-base",
      },
    },
    // A row that does nothing shows no pointing hand.
    locked: { true: { row: "cursor-default text-fg-muted" } },
  },
});

/** A pupil as the list shows him: the shirt number in his circle, the whole name, the role's letter and a muted line of facts. */
type ListedPupil = { name: Words; nummer: number | null; mark?: RolleMarkProps; line: Copy };

/** A pupil to choose, who stays in the keys' reach where `locked`, so his line can say why. */
export type SpotRow = ListedPupil & { id: string; locked: boolean; onChoose: () => void };

/** The pupils who stand in one place of the line-up, under its name. */
export type SpotGroup = { head: Copy; rows: ReadonlyArray<SpotRow> };

/** Who holds the spot: why someone must act on him, and the act that takes him off it. */
type SpotHolder = ListedPupil & { issue?: Copy; onRemove: () => void };

/**
 * Moves the page until `spot` stands in the middle of the 30 % a phone's sheet leaves above it (`SheetFrame`'s
 * `belowTrigger`), on a short screen just under the frame's band, the page made long enough to scroll that far, and
 * answers the way back to where it stood.
 */
function lift(spot: Element): () => void {
  const { body, documentElement: root } = document;
  // The room a way back still under way holds.
  body.style.minHeight = "";
  const from = window.scrollY;
  const end = root.scrollHeight - window.innerHeight;
  const { top, height } = spot.getBoundingClientRect();
  const middle = Math.max(window.innerHeight * 0.15, 96);
  const to = Math.max(0, from + top + height / 2 - middle);
  body.style.minHeight = `${String(to + window.innerHeight)}px`;
  window.scrollTo({ top: to, behavior: "instant" });

  return () => {
    // The room goes once the page stands where it can stand without it, since a page cut short under its reader jumps.
    const settle = () => {
      if (window.scrollY > end + 1) return;
      body.style.minHeight = "";
      window.removeEventListener("scroll", settle);
    };
    // A page left while the sheet stood is hidden, and the scroll is another page's.
    if (spot.getClientRects().length === 0) {
      body.style.minHeight = "";
      return;
    }
    window.addEventListener("scroll", settle);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: from, behavior: still ? "instant" : "smooth" });
    settle();
  };
}

/** Runs `back` once the sheet it stands in has gone, after its exit, since React Aria places a sheet by the page's scroll. */
function Lowered({ back }: { back: RefObject<(() => void) | null> }) {
  const frame = useRef(0);
  useEffect(() => {
    // Strict mode runs the cleanup once on mount in development.
    cancelAnimationFrame(frame.current);
    return () => {
      frame.current = requestAnimationFrame(() => {
        back.current?.();
        back.current = null;
      });
    };
  }, [back]);
  return null;
}

/**
 * Takes the focus as the row mounts, the list opened by a press, rather than through `autoFocus`, which the lint bans for
 * a load-time grab: the list itself mounts before its rows.
 */
const takeFocus = (row: HTMLElement | null) => row?.focus({ preventScroll: true });

function Name({ name, mark }: Pick<ListedPupil, "name" | "mark">) {
  return (
    <>
      <span className="min-w-0 wrap-break-word">{textOf(name)}</span>
      {/* A word space, which the flex row draws nothing of, so the name reads the role as a word of its own. */}
      {mark !== undefined && " "}
      {mark !== undefined && <RolleMark {...mark} />}
    </>
  );
}

type SpotListProps = {
  /** The place the list fills: a line of the pitch, the Startelf or the bench. */
  place: Words;
  /** The pupil on the spot, `undefined` where it is free. */
  holder?: SpotHolder;
  groups: ReadonlyArray<SpotGroup>;
  /** Where the spot stands: on the pitch its list opens beside it, so its line stays in view, in a card's row under it. */
  ground: "pitch" | "card";
  /** The id of the words saying why someone must act on the holder. */
  describedBy?: string;
  /** The mark on the spot. */
  children: ReactNode;
};

/**
 * A spot of a line-up and the list that names a pupil for it: beside the spot on desktop, and on a phone a sheet under
 * it. The button is one element whoever holds the spot, so the focus a choice or a close hands back finds it.
 */
export function SpotList({ ground, describedBy, children, ...asked }: SpotListProps) {
  const [isOpen, setOpen] = useOpenUntilHidden();
  // The list as it closed, which its exit shows, where the choice would redraw it as it leaves.
  const [left, setLeft] = useState(asked);
  const { place, holder, groups } = isOpen ? asked : left;
  const change = (open: boolean) => {
    if (!open) setLeft(asked);
    setOpen(open);
  };
  const isDesktop = useDesktop();
  const back = useRef<(() => void) | null>(null);
  const size = isDesktop ? "desktop" : "phone";
  const s = spotList({ size });
  const title = holder?.name ?? place;

  const content = (
    <>
      <div className={s.head()}>
        {holder === undefined ? (
          <h2 className="font-semibold">{textOf(place)}</h2>
        ) : (
          <>
            <PupilDisc
              ground="card"
              nummer={holder.nummer}
              issue={holder.issue !== undefined}
            />
            <div className={s.words()}>
              <h2 className={s.name()}>
                <Name {...holder} />
              </h2>
              {holder.line !== "" && <span className={s.line()}>{holder.line}</span>}
              {holder.issue !== undefined && <span className="text-xs text-danger">{holder.issue}</span>}
            </div>
            <Button
              variant="secondary"
              label={COPY.shared.verb.remove}
              onPress={() => {
                change(false);
                holder.onRemove();
              }}
            />
          </>
        )}
      </div>
      {groups.length > 0 && (
        <ListBox
          aria-label={textOf(place)}
          data-kit-focus
          className={s.list()}>
          {groups.map(({ head, rows }, group) => (
            <ListBoxSection key={head}>
              <Header className={s.groupHead()}>
                <span>{head}</span> <span className="font-numeric">{formatNumber(rows.length)}</span>
              </Header>
              {rows.map((row, index) => (
                <ListBoxItem
                  key={row.id}
                  ref={group === 0 && index === 0 ? takeFocus : undefined}
                  id={row.id}
                  textValue={textOf(row.name)}
                  // Never React Aria's disabled item, which the keys pass over, so nobody would hear why.
                  onAction={
                    row.locked
                      ? undefined
                      : () => {
                          change(false);
                          row.onChoose();
                        }
                  }
                  data-kit-focus="option"
                  className={spotList({ size, locked: row.locked }).row()}>
                  <PupilDisc
                    ground="card"
                    size={32}
                    nummer={row.nummer}
                    muted={row.locked}
                  />
                  <span className={s.words()}>
                    <Text
                      slot="label"
                      className={s.name()}>
                      <Name {...row} />
                    </Text>
                    {row.line !== "" && (
                      <Text
                        slot="description"
                        className={s.line()}>
                        {row.line}
                      </Text>
                    )}
                  </span>
                  {row.locked && (
                    <Icon
                      glyph="locked"
                      size={16}
                    />
                  )}
                </ListBoxItem>
              ))}
            </ListBoxSection>
          ))}
        </ListBox>
      )}
    </>
  );

  return (
    <DialogTrigger
      isOpen={isOpen}
      onOpenChange={change}>
      <Tooltip
        label={COPY.shared.verb.lineUp}
        isDisabled={asked.holder !== undefined}>
        <AriaButton
          data-kit-focus="ring"
          aria-label={asked.holder === undefined ? COPY.shared.verb.lineUp : undefined}
          aria-describedby={describedBy}
          // In the press itself, ahead of the sheet, which React Aria places by the page's scroll as it mounts.
          onPress={({ target }: PressEvent) => {
            if (!isDesktop) back.current = lift(target);
          }}
          className={markLook({ ground, pressable: true })}>
          {children}
        </AriaButton>
      </Tooltip>
      {isDesktop ? (
        <Popover
          aria-label={textOf(title)}
          placement={ground === "pitch" ? "end top" : "bottom start"}
          offset={ground === "pitch" ? 8 : 4}
          crossOffset={ground === "pitch" ? -8 : 0}
          // Less where the window leaves less, the list scrolling inside.
          maxHeight={520}
          data-kit-focus
          className={menuPopover({ fit: "list" })}>
          {content}
        </Popover>
      ) : (
        <SheetFrame
          label={title}
          belowTrigger>
          <Lowered back={back} />
          {content}
        </SheetFrame>
      )}
    </DialogTrigger>
  );
}
