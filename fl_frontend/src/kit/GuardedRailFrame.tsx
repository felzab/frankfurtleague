import { RailFrame } from "./RailFrame";
import { RailFrameBoundary } from "./RailFrameBoundary";

import type { Route } from "next";
import type { ComponentProps } from "react";
import type { BarOrBack } from "./RailFrame";

/**
 * A rail frame inside the boundary answering a failure of its own reads, handed the menu once, so the error card
 * stands in the menu of the page it replaces. The boundary stands above the frame, since the reads it catches are
 * the frame's: an area's `error.tsx` stands inside the layout placing this, and catches none of them.
 *
 * An area's own way back is a read, as Konto's is, so it comes with the address the failed frame is drawn with instead
 * (`failed`): the read may be what failed.
 */
export function GuardedRailFrame({
  bar,
  back,
  ...frame
}: Omit<ComponentProps<typeof RailFrame>, "bar" | "back"> & BarOrBack<{ read: Promise<Route | null>; failed: Route }>) {
  return (
    <RailFrameBoundary
      groups={frame.groups}
      signIn={frame.foot.kind === "signIn" ? frame.foot.href : undefined}
      {...(back === undefined ? { bar } : { back: back.failed })}>
      <RailFrame
        {...frame}
        {...(back === undefined ? { bar } : { back: back.read })}
      />
    </RailFrameBoundary>
  );
}
