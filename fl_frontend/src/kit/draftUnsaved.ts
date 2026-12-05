import { createContext, useContext } from "react";

import type { Copy } from "@/core/copy";

/**
 * Why an editor's own acts cannot run while its draft is unsaved: an act raises the record's version, so the draft's
 * save would be turned away as stale, and it runs on the stored values the boxes show changed.
 */
export const DraftUnsaved = createContext<Copy | undefined>(undefined);

/** Why an act cannot run: its record's reason first, since the draft's save would not open the act, else the draft's. */
export function useLocked(locked: Copy | undefined): Copy | undefined {
  const unsaved = useContext(DraftUnsaved);
  return locked ?? unsaved;
}
