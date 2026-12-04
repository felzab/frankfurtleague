import { Fragment } from "react";

import { Link } from "./Link";
import { tv } from "./tv";

import type { ConsentLine as Line } from "@/core/consentWordings";

const consentLine = tv({ base: "text-sm text-fg-muted" });

/**
 * A muted line in the description's grade that may hold a link, such as a consent's wording or a form's notice: a
 * control it describes names it by `id` in its `aria-describedby`, since a field's own description slot cannot carry
 * the link. A line no control names, such as the registration's objection, takes no id.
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
