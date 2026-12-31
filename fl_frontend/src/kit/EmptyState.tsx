import { COPY } from "@/core/copy/shared";

import { cardSurface, rowHeight } from "./cardStyles";
import { Icon } from "./Icon";
import { Link } from "./Link";
import { tv } from "./tv";

import type { Copy, TextLink, Words } from "@/core/copy";
import type { IconName } from "./Icon";

/**
 * An empty list's cause apart from its wording, so that the catalogue words each cause in the list's own plural and a
 * search can empty any list and still be said.
 */
export type EmptyStateProps = {
  kind: "search" | "filter" | "none" | "skipped" | "unrecorded" | "deleted";
  /** Said of a list with nothing in it yet in place of its plural's sentence, such as when a planned season's fills. */
  sentence?: Copy;
  /**
   * The list's own plural: its title's entry where its title is a plural, „Spielorte“, and otherwise the noun the
   * catalogue keeps for its rows, „Sperren“ under the title „Sperrliste“.
   */
  plural: Copy;
  /**
   * The list is one record named by a masculine or neuter noun, so that it reads „Noch kein Kader.“, while a feminine
   * one, „Tabelle“, reads as a plural does.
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
  /** The mark over a list with nothing in it yet, nothing recorded or its people deleted: the list's own rail mark, ⓘ where it names none. */
  glyph?: IconName;
};

/** A list of open work with nothing waiting, which no search or filter narrows, so it names no plural. */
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
      return props.sentence ?? (props.one === true ? COPY.shared.empty.noneOne(props.plural) : COPY.shared.empty.none(props.plural));
    case "search":
      return COPY.shared.empty.search(props.searchPlural ?? props.plural);
    case "skipped":
      return COPY.shared.empty.skipped(props.plural);
    case "unrecorded":
      return props.one === true ? COPY.shared.empty.unrecordedOne(props.plural) : COPY.shared.empty.unrecorded(props.plural);
    case "deleted":
      return COPY.shared.empty.deleted;
    case "filter":
      return COPY.shared.empty.filter(props.plural);
  }
}

/**
 * The empty state inside the list's box, a list with nothing in it yet, nothing recorded or its people deleted showing the
 * blank slate and every other emptied list one row.
 */
export function EmptyState(props: EmptyStateProps | Clear) {
  if (props.kind === "none" || props.kind === "unrecorded" || props.kind === "deleted") {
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

/** The empty state in a box of its own, where nothing else draws one, so every page's empty list stands in a box. */
export function EmptyBox(props: EmptyStateProps) {
  return (
    <div className={cardSurface({ class: "overflow-hidden" })}>
      <EmptyState {...props} />
    </div>
  );
}
