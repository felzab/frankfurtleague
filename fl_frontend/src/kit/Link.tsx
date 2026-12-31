import { textOf } from "@/core/copy";

import { buttonLook } from "./buttonStyles";
import { cardHover } from "./cardStyles";
import { hoverLook } from "./hoverStyles";
import { Icon } from "./Icon";
import { IconLink } from "./IconLink";
import { entryMark } from "./menuStyles";
import { tv } from "./tv";
import { NavigationLink } from "./WholePage";

import type { Copy, TextLink, Words } from "@/core/copy";
import type { Route } from "next";
import type { ReactNode } from "react";
import type { IconName } from "./Icon";

const linkMark = tv({ base: `text-brand underline ${hoverLook({ host: "link", answer: "line" })}` });

const link = tv({
  variants: {
    // Underlined inside running text alone, since a link standing on its own is known by its place.
    placement: {
      text: linkMark(),
      standalone: `text-brand ${hoverLook({ host: "link", answer: "underline" })}`,
      // A name struck through, such as a player who did not turn up: the pointer's underline joins the strike.
      struck: `text-brand line-through ${hoverLook({ host: "link", answer: "struckUnderline" })}`,
      // A line of detail that leads on, such as a team's place under its name: muted until the pointer is over it.
      detail: `text-fg-muted transition-colors duration-(--motion-state) ${hoverLook({ host: "link", answer: "fullUnderline" })}`,
      // A row's name takes its row's colour, muted in a row that no longer counts.
      row: "text-inherit after:absolute after:inset-0 after:content-['']",
      card: `block text-fg ${cardHover()}`,
      // The classic footer's links, its words and its sponsors' logos: muted until the pointer is over them.
      footer: `rounded-md text-sm leading-6 text-fg-muted transition-colors duration-(--motion-state) ${hoverLook({ host: "link", answer: "fullUnderline" })}`,
      // Drawn by `buttonLook` in the look the link names.
      button: "",
      // Drawn by `frameLink` in its `link` tone.
      frame: "",
      // An entry of a reading page's contents list, on the list's 2-px track: muted until the pointer is over it, and
      // the section the reader is in marked by the track's brand stretch and its words in full.
      contents: `block border-s-2 border-border py-1.5 ps-4 text-sm text-fg-muted transition-colors duration-(--motion-state) aria-[current=location]:border-brand aria-[current=location]:font-medium aria-[current=location]:text-fg ${hoverLook({ host: "link", answer: "words" })}`,
    },
    // A card standing as a row of a list's columns: a grid of those columns rather than a block.
    subgrid: {
      true: "col-span-full grid grid-cols-subgrid",
      false: "",
    },
  },
});

/** A link the frames draw themselves, as tall as every control, coloured by the ground it stands on. */
export const frameLink = tv({
  base: "flex h-8 items-center rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors duration-(--motion-state) pointer-coarse:h-10",
  variants: {
    tone: {
      // On the band, the page the visitor is on, in full white, which still takes an underline so every link answers the pointer.
      band: `text-on-brand ${hoverLook({ host: "link", answer: "underline" })}`,
      // On the band, every other page: the white dimmed until the pointer is over it.
      bandMuted: `text-on-brand/75 ${hoverLook({ host: "link", answer: "bandUnderline" })}`,
      // The title strip's: muted until the pointer is over it.
      strip: `text-fg-muted ${hoverLook({ host: "link", answer: "fullUnderline" })}`,
      // The strip's way to a record's own page, after the record's chip: marked as a link in running text is, since
      // muted words beside a chip read as the chip's sentence going on.
      link: linkMark(),
      // The rail's foot: filled under the pointer as the rail's entries are.
      rail: `text-fg ${hoverLook({ host: "link" })}`,
    },
  },
});

/** An entry of a list a frame opens, as tall as every control, a phone sheet's marking the page one is on as the rail does. */
export const menuEntry = tv({
  base: `flex items-center gap-3 rounded-md px-3 font-medium text-fg ${entryMark({ mark: "place" })}`,
  variants: {
    size: {
      desktop: "h-8 text-sm",
      phone: "min-h-10 text-base",
    },
  },
});

// A card's ring is drawn inside it, since a list's card would otherwise clip it.
const FOCUS = {
  text: "text",
  standalone: "ring",
  struck: "ring",
  detail: "ring",
  row: "row",
  card: "inset",
  footer: "text",
  button: "ring",
  frame: "ring",
  contents: "ring",
} as const;

/** The link's words: the catalogue's, or a record's own name, such as a club's or a venue's. */
type Worded = { label: Words; children?: never };

/**
 * A link drawn as a button: `primary` for a page's one next step, `secondary` for a way on beside it or where no single
 * next step stands, and `quiet` for the lesser way on beneath a primary one.
 */
type Button = {
  placement: "button";
  look: "primary" | "secondary" | "quiet";
  leadingIcon?: IconName;
} & NewTab &
  Worded;

/** For a page of the site linked from a dialog, whose input a navigation would drop. */
type NewTab = { newTab?: true };

/**
 * A glyph alone, in the icon-only button's look: `label`, at most five words, is its name, which the kit's
 * tooltip shows above it.
 */
type IconOnly = { placement: "icon"; icon: IconName; label: Copy; children?: never; fullPage?: never; prefetch?: never };

/**
 * A row's link, its record's name stretched over the row, whose content may be markup, as a club's plaque with the name
 * a phone hides visually, so the link keeps the full name where only the plaque shows.
 */
type Row = { placement: "row" } & (Worded | { children: ReactNode; label?: never });

/** A link of the classic footer: its words, or a sponsor's logo with its short name. */
type Footer = { placement: "footer" } & (Worded | { children: ReactNode; label?: never });

/**
 * An entry of a reading page's contents list, `current` marking the reader's section as `aria-current="location"`,
 * WAI-ARIA's value for the current place in a table of contents.
 */
type Contents = { placement: "contents"; current: boolean } & Worded;

/**
 * The title strip's way to a record's own page, a whole document where `fullPage` asks it, which the frames' own links,
 * drawn with Next's client navigation, cannot be.
 */
type Frame = { placement: "frame" } & Worded;

type Card = {
  placement: "card";
  /** The card's content, the link's accessible name read as one line, holding nothing interactive, which a link may not. */
  children: ReactNode;
  label?: never;
  /** A row of a list whose columns run through it: the card takes the list's columns. */
  subgrid?: true;
};

/** Another site's address, which opens in a new tab, decided from the address so no caller has a flag to forget. */
const ELSEWHERE = /^https?:\/\//;

/** The one way to go somewhere, its press the pending navigation the frames' bar shows. */
export function Link<T extends string>(
  props: {
    href: Route<T>;
    /** A sponsor's site: the link is marked paid, `rel="sponsored"`, for the search engines that follow it. */
    sponsored?: boolean;
    /**
     * Loads the target as a whole document, the one way from a pop-up to the page it stands for, since an intercepting
     * route catches every client navigation to its address.
     */
    fullPage?: boolean;
    /** Next's own `prefetch`: `false` for a link of a page of many, sparing what no click uses. */
    prefetch?: false;
  } & (
    | ({ placement: "text" } & NewTab & Worded)
    | ({ placement: "standalone" | "struck" | "detail" } & Worded)
    | Row
    | Footer
    | Button
    | Card
    | Frame
    | Contents
    | IconOnly
  ),
) {
  const { href, sponsored = false, fullPage = false, prefetch } = props;
  const elsewhere = ELSEWHERE.test(href);
  const rel = [sponsored ? "sponsored" : "", elsewhere ? "noopener noreferrer" : ""].filter((word) => word !== "").join(" ");
  const newTab = (props.placement === "button" || props.placement === "text") && props.newTab === true;
  const tab = { target: elsewhere || newTab ? "_blank" : undefined, rel: rel === "" ? undefined : rel };
  if (props.placement === "icon") {
    return (
      <IconLink
        href={props.href}
        icon={props.icon}
        label={props.label}
        className={buttonLook({ look: "icon", host: "link" })}
        {...tab}
      />
    );
  }
  const button = props.placement === "button" ? props : undefined;
  const anchor = {
    href,
    "data-kit-focus": FOCUS[props.placement],
    className:
      button !== undefined
        ? buttonLook({ look: button.look, host: "link" })
        : props.placement === "frame"
          ? frameLink({ tone: "link" })
          : link({ placement: props.placement, subgrid: props.placement === "card" && props.subgrid === true }),
    "aria-current": props.placement === "contents" && props.current ? ("location" as const) : undefined,
    ...tab,
  };
  const words = (
    <>
      {button?.leadingIcon !== undefined && (
        <Icon
          glyph={button.leadingIcon}
          size={16}
        />
      )}
      {props.children ?? (props.label === undefined ? null : textOf(props.label))}
    </>
  );
  // A new tab loads a whole document, so nothing a prefetch brings would be used.
  return fullPage || newTab ? (
    <a {...anchor}>{words}</a>
  ) : (
    <NavigationLink
      {...anchor}
      prefetch={prefetch}>
      {words}
    </NavigationLink>
  );
}

/** A run of text: catalogue words, with links set inside it, each named by the catalogue or by its own data, such as an address. */
export type ProseText = ReadonlyArray<Copy | TextLink<Words>>;

export function Run({ text }: { text: ProseText }) {
  return text.map((part, index) =>
    typeof part === "string" ? (
      part
    ) : (
      <Link
        key={index}
        href={part.href}
        placement="text"
        label={part.label}
      />
    ),
  );
}
