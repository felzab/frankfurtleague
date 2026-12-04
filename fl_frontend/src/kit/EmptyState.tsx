import { COPY } from "@/core/copy/shared";

import { cardSurface, rowHeight } from "./cardStyles";
import { Icon } from "./Icon";
import { Link } from "./Link";
import { tv } from "./tv";

import type { Copy, TextLink, Words } from "@/core/copy";
import type { IconName } from "./Icon";

/**
 * An empty list's cause, apart from its wording: `kind` says what emptied it, a search, the filters, nothing there
 * yet, a person who left every row out of a run, as the Sammel-Zusage's check table does where each card was
 * skipped, or a closed record holding none, which takes no more; the catalogue words each cause with the list's own
 * plural, so a search can empty any list and still be said.
 */
export type EmptyStateProps = {
  kind: "search" | "filter" | "none" | "skipped" | "unrecorded";
  /**
   * The list's own plural: its title's entry where its title is a plural, „Spielorte“, and otherwise the noun the
   * catalogue keeps for its rows, „Sperren“ under the title „Sperrliste“.
   */
  plural: Copy;
  /**
   * The list is one record named by a masculine or neuter noun rather than a plural, as a team's „Kader“, so
   * nothing there yet reads „Noch kein Kader.“ and none in a closed record „Kein Kader eingetragen.“; a feminine one,
   * „Tabelle“, reads as a plural does.
   */
  one?: true;
  /**
   * The plural a search finding nothing names, where the list's own is not its rows': a team's „Kader“ is searched for
   * its „Spieler“, „Keine Spieler für diese Suche.“
   */
  searchPlural?: Copy;
  /**
   * A muted line under the sentence of a list with nothing in it yet, saying where its records come from: the
   * catalogue's words around one link, such as the league's address a team's registration link comes from.
   */
  line?: readonly [Copy, TextLink<Words>, Copy];
  /** The mark over a list with nothing in it yet: the list's own rail mark, ⓘ where it names none. */
  glyph?: IconName;
};

/**
 * A list of open work with nothing waiting, such as an Übersicht card or Administratoren's „Angekündigt“: „Nichts
 * offen.“ No search or filter narrows
 * such a list, so it names no plural.
 */
export type Clear = { kind: "clear" };

const slate = tv({
  slots: {
    // As wide as its list's place whatever the container aligns, so it centres on the box and not on its own words.
    root: "grid w-full justify-items-center gap-3 px-4 py-8 text-center",
    mark: "text-fg-muted",
    sentence: "text-base text-fg-muted",
  },
});

/** The sentence an empty list says, worded by what emptied it in the list's own plural, its box's and its search's. */
export function sentenceOf(props: EmptyStateProps | Clear): Copy {
  switch (props.kind) {
    case "clear":
      return COPY.shared.empty.nothingOpen;
    case "none":
      return props.one === true ? COPY.shared.empty.noneOne(props.plural) : COPY.shared.empty.none(props.plural);
    case "search":
      return COPY.shared.empty.search(props.searchPlural ?? props.plural);
    case "skipped":
      return COPY.shared.empty.skipped(props.plural);
    case "unrecorded":
      return props.one === true ? COPY.shared.empty.unrecordedOne(props.plural) : COPY.shared.empty.unrecorded(props.plural);
    case "filter":
      return COPY.shared.empty.filter(props.plural);
  }
}

/**
 * The empty state, standing inside the list's box, which its caller draws. A list with nothing in it yet
 * shows the blank slate: its muted mark over the sentence, and the line saying where its records come from, centred.
 * A list a search, the filters or a run's skips emptied keeps one row, its sentence, and so does a list of open work
 * with nothing waiting.
 */
export function EmptyState(props: EmptyStateProps | Clear) {
  if (props.kind === "none") {
    const s = slate();
    return (
      <div className={s.root()}>
        <span className={s.mark()}>
          <Icon
            glyph={props.glyph ?? "info"}
            size={18}
          />
        </span>
        <p className={s.sentence()}>{sentenceOf(props)}</p>
        {props.line !== undefined && (
          <p className="text-sm text-fg-muted">
            {props.line[0]}
            <Link
              href={props.line[1].href}
              placement="text"
              label={props.line[1].label}
            />
            {props.line[2]}
          </p>
        )}
      </div>
    );
  }
  return (
    <div className={`grid ${rowHeight()} grid-cols-1 items-center px-4 py-3 text-base text-fg-muted lg:py-0 lg:text-sm`}>
      <p>{sentenceOf(props)}</p>
    </div>
  );
}

/**
 * The empty state in the list's own box, where nothing else draws the box: a list of cards, matches or tiles, a group or
 * a season holding none, or a list card a search emptied, whose place the box takes as `Table`'s box stays when its rows
 * go. Every page's empty list so stands in its list's box, or its section's where an editor section holds the list, whoever
 * reads it.
 */
export function EmptyBox(props: EmptyStateProps) {
  return (
    <div className={cardSurface({ class: "overflow-hidden" })}>
      <EmptyState {...props} />
    </div>
  );
}
