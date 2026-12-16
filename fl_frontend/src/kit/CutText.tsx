"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";

import type { PointerEvent, ReactNode } from "react";

/**
 * Whether words overflow their box, which is how the browser reports a cut: across it on one line, or below it on a
 * clamped name's last line, past the one pixel two rounded heights may differ by.
 */
const isCut = (box: HTMLElement) => box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight + 1;

/** The whole words of a cut text standing under a point of the viewport, or nothing where none does. */
type Probe = (x: number, y: number) => string | undefined;

const RowProbes = createContext<Set<Probe> | null>(null);

/**
 * A row whose stretched link takes every pointer, so that the part holding the link carries in its `title` the cut
 * words each cut text reports under the pointer.
 */
export function CutRow({ children }: { children: ReactNode }) {
  // The row stays one link to a click, the keyboard and a screen reader, so no part is lifted over it.
  const [probes] = useState(() => new Set<Probe>());
  return <RowProbes value={probes}>{children}</RowProbes>;
}

/** The cut words under the pointer, asked of every cut text in the row as the pointer moves, for a `title`. */
function useWordsUnderPointer(probes: Set<Probe> | null) {
  const [words, setWords] = useState<string>();
  const onPointerMove = (event: PointerEvent<HTMLSpanElement>) => {
    if (probes === null) return;
    const { clientX, clientY } = event;
    setWords([...probes].map((probe) => probe(clientX, clientY)).find((found) => found !== undefined));
  };
  return [words, setWords, onPointerMove] as const;
}

/**
 * What holds a `CutRow`'s stretched link where no cut text does: the pointer reaches it alone, so it carries the cut
 * words under the pointer in its `title`, as a cut text holding the link does.
 */
export function CutHost({ className, children }: { className: string; children: ReactNode }) {
  const [title, , onPointerMove] = useWordsUnderPointer(useContext(RowProbes));
  return (
    <span
      className={className}
      title={title}
      onPointerMove={onPointerMove}>
      {children}
    </span>
  );
}

/**
 * Words cut with „…“, whole in the browser's tooltip only while they are cut, judged as the pointer arrives, so that a
 * name shown in full is never repeated over it.
 */
export function CutText({ text, className, id, children }: { text: string; className: string; id?: string; children?: ReactNode }) {
  const probes = useContext(RowProbes);
  const box = useRef<HTMLSpanElement>(null);
  const [title, setTitle, underPointer] = useWordsUnderPointer(probes);
  useEffect(() => {
    if (probes === null) return;
    const probe: Probe = (x, y) => {
      const own = box.current;
      if (own === null) return undefined;
      const { left, right, top, bottom } = own.getBoundingClientRect();
      return x >= left && x <= right && y >= top && y <= bottom && isCut(own) ? text : undefined;
    };
    probes.add(probe);
    return () => {
      probes.delete(probe);
    };
  }, [probes, text]);
  return (
    <span
      ref={box}
      id={id}
      className={className}
      title={title}
      onPointerEnter={probes === null ? (event) => setTitle(isCut(event.currentTarget) ? text : undefined) : undefined}
      onPointerMove={probes === null ? undefined : underPointer}>
      {children ?? text}
    </span>
  );
}
