import { smallCaps } from "./cardStyles";
import { FieldStack } from "./FieldStack";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { ReactNode } from "react";

const fieldGroup = tv({
  slots: {
    // `min-w-0`, since a fieldset is at least as wide as its content, which would push a row of fields past its box.
    root: "grid w-full min-w-0 not-first:mt-2",
    name: smallCaps({ class: "mb-2" }),
  },
});

/**
 * A few fields under one name, a `fieldset` whose legend a screen reader says before each field's label and which,
 * being no heading, takes no rung in the outline.
 */
export function FieldGroup({ name, children }: { name: Copy; children: ReactNode }) {
  const slots = fieldGroup();
  return (
    <fieldset className={slots.root()}>
      <legend className={slots.name()}>{name}</legend>
      <FieldStack>{children}</FieldStack>
    </fieldset>
  );
}
