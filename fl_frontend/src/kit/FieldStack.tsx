import { fieldStack } from "./fieldStyles";

import type { ReactNode } from "react";

/** A form's fields one under another in one rhythm, which every container of fields draws, so none writes its own gap. */
export function FieldStack({ children }: { children: ReactNode }) {
  return <div className={fieldStack()}>{children}</div>;
}
