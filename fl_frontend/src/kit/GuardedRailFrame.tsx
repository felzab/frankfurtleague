import { RailFrame } from "./RailFrame";
import { RailFrameBoundary } from "./RailFrameBoundary";

import type { Route } from "next";
import type { ComponentProps } from "react";
import type { BarOrBack } from "./RailFrame";

/**
 * A rail frame inside the boundary answering a failure of its own reads, which an area's `error.tsx` inside the layout
 * cannot catch, its way back `failed` standing in for the read that may be what failed.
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
