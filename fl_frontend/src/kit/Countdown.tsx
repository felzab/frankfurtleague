"use client";

import { useEffect, useState } from "react";

import { now } from "@/core/clock";
import { PUBLIC_COPY } from "@/core/copy/public";
import { formatNumber } from "@/core/format";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@/core/timeUnits";

const UNIT = PUBLIC_COPY.landing.saison;

function remaining(target: number, at: number) {
  const left = Math.max(0, target - at);
  return {
    days: Math.floor(left / DAY_MS),
    hours: Math.floor((left % DAY_MS) / HOUR_MS),
    minutes: Math.floor((left % HOUR_MS) / MINUTE_MS),
  };
}

/**
 * The time left until `target`, counted from `seed` on its first render so that the server's markup and the hydration's
 * agree, and without seconds, since a figure ticking every second never rests.
 */
export function Countdown({ target, seed }: { target: string; seed: number }) {
  const instant = Date.parse(target);
  const [at, setAt] = useState(seed);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const current = now().getTime();
      setAt(current);
      const left = instant - current;
      // The minutes figure drops once what is left passes its next whole minute.
      if (left > 0) timer = setTimeout(tick, (left % MINUTE_MS) + 1);
    };
    tick();
    return () => {
      clearTimeout(timer);
    };
  }, [instant]);

  const { days, hours, minutes } = remaining(instant, at);
  const units = [
    ["days", days, UNIT.days],
    ["hours", hours, UNIT.hours],
    ["minutes", minutes, UNIT.minutes],
  ] as const;
  return (
    <div
      role="timer"
      className="grid grid-cols-3 gap-2">
      {units.map(([key, figure, unit]) => (
        <span
          key={key}
          className="grid justify-items-center gap-0.5 rounded-lg bg-bg px-2 py-3">
          <span className="font-heading text-3xl tracking-display">{formatNumber(figure)}</span>
          <span className="text-xs text-fg-muted">{unit(figure)}</span>
        </span>
      ))}
    </div>
  );
}
