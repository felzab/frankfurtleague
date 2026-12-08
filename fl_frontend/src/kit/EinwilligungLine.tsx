import { Fragment } from "react";

import { Link } from "./Link";
import { tv } from "./tv";

import type { EinwilligungLine as Line } from "@/core/einwilligungWordings";

const einwilligungLine = tv({ base: "text-sm text-fg-muted" });

/**
 * A muted line that may hold a link, named by `id` in the `aria-describedby` of a control it describes, since a field's
 * own description slot cannot carry the link.
 */
export function EinwilligungLine({
  id,
  line,
  newTab,
}: {
  id?: string;
  line: Line;
  /** Set in a dialog, whose input a navigation would drop. */
  newTab?: true;
}) {
  return (
    <p
      id={id}
      className={einwilligungLine()}>
      {line.map((part) => (
        <Fragment key={typeof part === "string" ? part : part.href}>
          {typeof part === "string" ? (
            part
          ) : (
            <Link
              href={part.href}
              placement="text"
              newTab={newTab}
              label={{ record: part.label }}
            />
          )}
        </Fragment>
      ))}
    </p>
  );
}
