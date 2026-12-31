import { FieldGroup } from "./FieldGroup";
import { FieldStack } from "./FieldStack";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { ReactNode } from "react";

const fieldRows = tv({
  slots: {
    // The row lays out its field's own parts, so a field needs no form of its own, and a message ends under the
    // control, running left past a short field's edge rather than being cut there.
    row: "w-full [&_[data-kit-message]]:col-span-full [&_[data-kit-message]]:text-end @max-[17rem]:[&_[data-kit-message]]:text-start [&>*]:grid [&>*]:grid-cols-[minmax(0,1fr)_auto] [&>*]:gap-x-3 [&>*]:gap-y-1.5 @max-[17rem]:[&>*]:grid-cols-[minmax(0,1fr)] [&>*>:first-child]:self-center [&>*>:first-child]:truncate @max-[17rem]:[&>*>:first-child]:whitespace-normal",
  },
});

/**
 * Values of one kind, or a span's two ends, as rows, each label at the far left and its field at the far right, so
 * that no label wraps in a phone's narrow box; under enlarged text each label stands above its field. A lone field keeps
 * its label above, save the rows a switch reveals within such a group, `revealed`, which may be a single one.
 */
export function FieldRows({
  label,
  children,
}:
  | { label?: Copy; revealed?: never; children: readonly [ReactNode, ReactNode, ...ReactNode[]] }
  | { label?: never; revealed: true; children: ReactNode }) {
  const slots = fieldRows();
  const rows = [children].flat().map((child, index) => (
    <div
      // A row's place is its identity only because each field it holds carries its own key: revealed rows change in number.
      key={index}
      className={slots.row()}>
      {child}
    </div>
  ));
  return label === undefined ? <FieldStack>{rows}</FieldStack> : <FieldGroup name={label}>{rows}</FieldGroup>;
}
