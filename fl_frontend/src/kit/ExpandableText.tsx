"use client";

import { useEffect, useRef, useState } from "react";

import { Button } from "react-aria-components/Button";
import { usePress } from "react-aria/usePress";

import { COPY } from "@/core/copy/shared";

import { hoverLook } from "./hoverStyles";
import { tv } from "./tv";

import type { RecordText } from "@/core/copy";

const text = tv({
  slots: {
    root: "relative text-sm",
    // Three lines and no more while folded, cut without „…“: „Mehr“ stands over the third line's end.
    body: "whitespace-pre-line",
    more: `cursor-pointer text-brand underline ${hoverLook({ host: "aria", answer: "line" })}`,
  },
  variants: {
    open: {
      false: {
        body: "max-h-[3lh] overflow-hidden",
        // On the card's own fill, a short fade before it, so the line runs into the word rather than under it.
        more: "absolute end-0 bottom-0 bg-bg-card ps-1 before:absolute before:inset-y-0 before:end-full before:w-6 before:bg-linear-to-r before:from-transparent before:to-bg-card",
      },
      true: { body: "cursor-pointer" },
    },
  },
});

/**
 * A record's long text folded to three lines, whether it runs on measured in the browser, so that it stands folded
 * without „Mehr“ until the page hydrates.
 */
export function ExpandableText({ text: words }: { text: RecordText }) {
  const [isOpen, setOpen] = useState(false);
  const [runsOn, setRunsOn] = useState(false);
  const body = useRef<HTMLParagraphElement>(null);
  // A pointer's convenience beside the button, which is the one control a keyboard and a reader reach.
  const { pressProps } = usePress({ isDisabled: !isOpen, onPress: () => setOpen(false) });

  useEffect(() => {
    const element = body.current;
    if (element === null || isOpen) return;
    const measure = () => setRunsOn(element.scrollHeight > element.clientHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [isOpen]);

  const slots = text({ open: isOpen });
  return (
    <div className={slots.root()}>
      <p
        ref={body}
        className={slots.body()}
        {...pressProps}>
        {words.record}
        {/* A word space rather than a margin: where the word wraps to a line of its own, the space falls away at
            the break and the word starts flush with the text, where a margin would indent it. */}
        {isOpen && " "}
        {(runsOn || isOpen) && (
          <Button
            aria-expanded={isOpen}
            data-kit-focus="text"
            className={slots.more()}
            onPress={() => setOpen(!isOpen)}>
            {isOpen ? COPY.template.less : COPY.template.more}
          </Button>
        )}
      </p>
    </div>
  );
}
