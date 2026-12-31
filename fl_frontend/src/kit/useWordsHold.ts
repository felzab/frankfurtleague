import { useCallback } from "react";

import { useFilter } from "react-aria/useFilter";

/** „8.1.“ and „8. 1.“ as „08.01.“, the way every date is written here. */
const withDateZeros = (typed: string) =>
  typed.replace(/(?<=\b\d\d?\.) (?=\d\d?\.)/gu, "").replace(/\b\d(?=\.\d\d?\b)|(?<=\b\d\d?\.)\d\b/gu, "0$&");

const withoutEszett = (text: string) => text.replace(/ß/giu, "ss");

/**
 * Whether words hold every word typed, in any order, case and accents aside and a hyphen read as a space, since few
 * people type a school's; German rules keep an umlaut a letter of its own, so „grun“ finds no „Grün“, and „ß“ is read
 * as the „ss“ many type for it, which they hold apart too. A number is found whole, so „9“ finds no 19, and a date without
 * its zeros as with them.
 */
export function useWordsHold() {
  const { contains } = useFilter({ sensitivity: "base" });
  // One function across renders, since React Aria filters a combo box's list afresh for each new one.
  return useCallback(
    (words: string, typed: string) =>
      withDateZeros(withoutEszett(typed))
        .split(/[\s.-]+/)
        .every((word) => (/^\d+$/.test(word) ? new RegExp(`(?<!\\d)${word}(?!\\d)`).test(words) : contains(withoutEszett(words), word))),
    [contains],
  );
}
