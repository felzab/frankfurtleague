import { useCallback } from "react";

import { useFilter } from "react-aria/useFilter";

/**
 * Whether words hold every word typed, in any order, case and accents aside and a hyphen read as a space, since few
 * people type a school's; German rules keep an umlaut a letter of its own, so „grun“ finds no „Grün“.
 */
export function useWordsHold() {
  const { contains } = useFilter({ sensitivity: "base" });
  // One function across renders, since React Aria filters a combo box's list afresh for each new one.
  return useCallback((words: string, typed: string) => typed.split(/[\s-]+/).every((word) => contains(words, word)), [contains]);
}
