import { Fragment } from "react";

import { Link } from "./Link";
import { tv } from "./tv";

import type { ConsentLine as Line } from "@/core/consentWordings";

const consentLine = tv({ base: "text-sm text-fg-muted" });

/**
 * A muted line that may hold a link, named by `id` in the `aria-describedby` of a control it describes, since a field's
 * own description slot cannot carry the link.
 */
export function ConsentLine({ id, line }: { id?: string; line: Line }) {
  return (
    <p
      id={id}
      className={consentLine()}>
      {line.map((part) => (
        <Fragment key={typeof part === "string" ? part : part.href}>
          {typeof part === "string" ? (
            part
          ) : (
            <Link
              href={part.href}
              placement="text"
              label={{ record: part.label }}
            />
          )}
        </Fragment>
      ))}
    </p>
  );
}
