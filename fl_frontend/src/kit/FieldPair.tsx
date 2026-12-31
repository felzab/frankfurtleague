import { tv } from "./tv";

import type { ReactNode } from "react";

const pairSide = tv({ base: "max-w-full min-w-0 flex-1 basis-24 has-[[data-kit-short]]:flex-none" });

/**
 * Two fields forming one value on one row at every width, a short side keeping its width so that a street and its
 * number end where the standard fields over and under them end; only enlarged text parts them.
 */
export function FieldPair({ children }: { children: [ReactNode, ReactNode] }) {
  const [first, second] = children;
  return (
    <div className="flex w-full max-w-field flex-wrap items-start gap-x-3 gap-y-4">
      <div className={pairSide()}>{first}</div>
      <div className={pairSide()}>{second}</div>
    </div>
  );
}
