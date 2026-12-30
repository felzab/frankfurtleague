import { TRIKOT_FARBEN } from "@/core/trikotFarben";

import type { Option } from "@/kit/OptionList";

/**
 * The colours as a list's choices, each beside its swatch, a colour `taken` muted and closed with no word why: a
 * season's colour is one team's, and the write refuses a second.
 */
export const trikotFarbeOptions = (taken: readonly string[]): readonly Option[] =>
  TRIKOT_FARBEN.map(({ value, label, hex }) => {
    const option = { id: value, label: { record: label }, swatch: hex };
    return taken.includes(value) ? { ...option, isDisabled: true } : option;
  });
