import { useCallback } from "react";

import { useFilter } from "react-aria/useFilter";

const withoutEszett = (text: string) => text.replace(/ß/giu, "ss");

/**
 * Whether words hold every word typed, in any order, case and accents aside and a hyphen read as a space, since few
 * people type a school's; German rules keep an umlaut a letter of its own, so „grun“ finds no „Grün“, and „ß“ is read
 * as the „ss“ many type for it, which they hold apart too.
 */
export function useWordsHold() {
  const { contains } = useFilter({ sensitivity: "base" });
  // One function across renders, since React Aria filters a combo box's list afresh for each new one.
  return useCallback(
    (words: string, typed: string) =>
      withoutEszett(typed)
        .split(/[\s-]+/)
        .every((word) => contains(withoutEszett(words), word)),
    [contains],
  );
}
