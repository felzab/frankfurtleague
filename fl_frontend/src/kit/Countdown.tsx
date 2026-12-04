"use client";

import { useEffect, useState } from "react";

import { now } from "@/core/clock";
import { PUBLIC_COPY } from "@/core/copy/public";
import { formatNumber } from "@/core/format";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "@/core/timeUnits";

function remaining(start: number, at: number) {
  const left = Math.max(0, start - at);
  return {
    days: Math.floor(left / DAY_MS),
    hours: Math.floor((left % DAY_MS) / HOUR_MS),
    minutes: Math.floor((left % HOUR_MS) / MINUTE_MS),
  };
}

/**
 * The time left until the season's start, counted from `seed` on its first render so that the server's markup and the
 * hydration's agree, and without seconds, since a figure ticking every second never rests.
 */
export function Countdown({ start, seed }: { start: string; seed: number }) {
  const target = Date.parse(start);
  const [at, setAt] = useState(seed);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      const current = now().getTime();
      setAt(current);
      const left = target - current;
      // The minutes figure drops once what is left passes its next whole minute.
      if (left > 0) timer = setTimeout(tick, (left % MINUTE_MS) + 1);
    };
    tick();
    return () => {
      clearTimeout(timer);
    };
  }, [target]);

  const { days, hours, minutes } = remaining(target, at);
  const units = [
    [days, PUBLIC_COPY.landing.saison.days],
    [hours, PUBLIC_COPY.landing.saison.hours],
    [minutes, PUBLIC_COPY.landing.saison.minutes],
  ] as const;
  return (
    <div
      role="timer"
      className="grid grid-cols-3 gap-2">
      {units.map(([figure, unit]) => (
        <span
          key={unit}
          className="grid justify-items-center gap-0.5 rounded-lg bg-bg px-2 py-3">
          <span className="font-heading text-3xl tracking-display">{formatNumber(figure)}</span>
          <span className="text-xs text-fg-muted">{unit}</span>
        </span>
      ))}
    </div>
  );
}
