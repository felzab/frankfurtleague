"use client";

import { useState } from "react";

import {
  Menu as AriaMenu,
  Header,
  MenuContext,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Popover,
  Separator,
  SubmenuTrigger,
} from "react-aria-components/Menu";
import { Text } from "react-aria-components/Text";

import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { formatNumber } from "@/core/format";

import { nameWithChips, smallCaps } from "./cardStyles";
import { Chip } from "./Chip";
import { Icon } from "./Icon";
import { menuEntry } from "./Link";
import { entryMark, menuPopover } from "./menuStyles";
import { RolleMark } from "./RolleMark";
import { SheetFrame } from "./Sheet";
import { tv } from "./tv";
import { useDesktop } from "./useDesktop";
import { useOpenUntilHidden } from "./useOpenUntilHidden";
import { NavigationLink, usePressed } from "./WholePage";

import type { Copy, RecordText, Words } from "@/core/copy";
import type { Route } from "next";
import type { ReactElement, ReactNode } from "react";
import type { ChipProps } from "./Chip";
import type { RolleMarkProps } from "./RolleMark";

/**
 * A link in a menu, `isCurrent` marking the one in force, with a second line saying more of where it leads, as the
 * seats a person holds on a team under the team's name.
 */
export type MenuLink = {
  href: Route;
  isCurrent?: boolean;
  label: Words;
  detail?: Words;
  /** For a step the browser's Back should skip, such as a season switch: the address takes the current history entry's place. */
  replace?: boolean;
};

/** One entry of a menu, its words alone with no glyph before them, since a menu holds a few entries read by their words. */
export type MenuEntry =
  | ({ kind: "link" } & MenuLink)
  | {
      kind: "action";
      label: Copy;
      /** An action that destroys, worded in the danger hue as its button would be, standing after the other entries. */
      tone?: "danger";
      onAction: () => void;
    }
  /**
   * An action that cannot run on the record as it stands, reached by the keys with its reason as its description, never
   * React Aria's disabled entry, which the keys pass over, so nobody would hear why.
   */
  | { kind: "locked"; label: Copy; reason: Copy }
  /** A second list, beside the menu on desktop and as a second sheet with „Zurück“ on a phone. */
  | { kind: "submenu"; label: Copy; links: ReadonlyArray<MenuLink> }
  /**
   * A record to choose, such as a pupil for a line-up's spot: its figure before its name, the marks the name carries, a
   * fact at its end. `locked` keeps it in the keys' reach with the reason under its name, as a locked action's.
   */
  | {
      kind: "record";
      id: string;
      label: Words;
      figure?: number | null;
      mark?: RolleMarkProps;
      chip?: ChipProps;
      end?: Words;
      locked?: Copy;
      onAction: () => void;
    };

/** Entries under a head of their own, such as the pupils a spot's menu lists by where each stands. */
export type MenuGroup = { head: Copy; entries: ReadonlyArray<MenuEntry> };

/** A group's entries, whether it stands under a head or not. */
const entriesIn = (group: ReadonlyArray<MenuEntry> | MenuGroup) => ("head" in group ? group.entries : group);

type MenuProps = {
  label: Copy;
  /** The kit control that opens it. */
  trigger: ReactElement;
  /**
   * Plain text above the entries, such as a person's name, the Funktion they act in and their address, or a notice, the
   * detail shown whole and wrapping.
   */
  head?: { name?: RecordText; line?: Copy; detail: Words };
  /** The entries, a separator after a group without a head, where a head parts two groups by itself. */
  groups: ReadonlyArray<ReadonlyArray<MenuEntry> | MenuGroup>;
  /** Where the menu opens on desktop: under its trigger, or above it for a trigger at the rail's foot. */
  placement: "below" | "above";
  /**
   * The trigger's edge the menu lines up with on desktop, the end for a trigger at a row's end, so the menu opens into
   * the row rather than past the viewport's edge; its centre for a trigger amid others, as a spot on a pitch.
   */
  align?: "start" | "center" | "end";
  /**
   * On desktop, the menu opens at its trigger's end instead, as a collapsed rail entry's tooltip does, and as
   * wide as its entries: its top level with the trigger's where it would open below, its foot where above.
   */
  beside?: boolean;
  /** On a phone, a sheet leaving its trigger in view above it, for a trigger the person still needs to see. */
  belowTrigger?: boolean;
  /** On desktop, as wide as its entries with the menu's floor, or as wide as a full-width trigger such as the rail's. */
  width?: "content" | "trigger";
  /** One row after the entries: its words at the start, a control at the end, such as the theme's glyphs. */
  foot?: { label: Copy; control: ReactNode };
};

type Size = "desktop" | "phone";

// An entry that acts shows the pointing hand, as every control does; an entry with an address renders an `a`, which
// shows it as every link does, so it takes `menuEntry` alone.
const item = tv({
  extend: menuEntry,
  base: "cursor-pointer",
  variants: {
    // A destroying action's words, in the hue its button's take.
    tone: { danger: "text-danger" },
    // A record's entry, which grows past the one line's height by its reason.
    grows: { true: "h-auto" },
    // An entry that does nothing shows no pointing hand.
    locked: { true: "cursor-default text-fg-muted" },
  },
  compoundVariants: [
    { grows: true, size: "desktop", class: "min-h-8" },
    { grows: true, size: "phone", class: "min-h-10" },
  ],
});

const foot = tv({
  base: "mt-1 flex items-center justify-between gap-3 border-t border-border px-3",
  variants: {
    size: {
      desktop: "pt-2 pb-1 text-sm",
      phone: "pt-3 pb-2 text-base",
    },
  },
});

// A menu dims nothing and blurs nothing: it stands on the page in the select's menu look.
const surface = (width: "content" | "trigger" = "content") => menuPopover({ fit: width === "trigger" ? "trigger" : "menu" });

function Entry({
  label,
  detail,
  back = false,
  hasMore,
  isChosen = false,
  wraps = false,
}: {
  label: string;
  detail?: string;
  /** The phone's second sheet's „Zurück“, the one row a glyph leads: the way back, as the sheet's own control. */
  back?: boolean;
  hasMore?: boolean;
  isChosen?: boolean;
  /** The detail is a sentence to read whole, a locked entry's reason: it wraps where every other detail is cut. */
  wraps?: boolean;
}) {
  return (
    <>
      {back && (
        <span className="text-fg-muted">
          <Icon
            glyph="back"
            size={16}
          />
        </span>
      )}
      {detail === undefined ? (
        <span className="min-w-0 truncate">{label}</span>
      ) : (
        // React Aria's two text slots: the entry is named by its label and described by its detail.
        <span className="grid min-w-0 py-1 leading-tight">
          <Text
            slot="label"
            className="truncate">
            {label}
          </Text>
          <Text
            slot="description"
            className={wraps ? "text-xs font-normal text-fg-muted" : "truncate text-xs font-normal text-fg-muted"}>
            {detail}
          </Text>
        </span>
      )}
      {isChosen && (
        <span className="ms-auto flex shrink-0">
          <Icon
            glyph="check"
            size={16}
          />
        </span>
      )}
      {hasMore === true && (
        <span className="ml-auto text-fg-muted">
          <Icon
            glyph="forward"
            size={16}
          />
        </span>
      )}
    </>
  );
}

/** The current link of a list, or `null` where it marks none; a list that marks one marks a pressed link at once. */
function useCurrent(links: ReadonlyArray<MenuLink>) {
  const pressed = usePressed(links.map((link) => link.href));
  const marks = links.some((link) => link.isCurrent !== undefined);
  return (marks ? pressed : undefined) ?? links.find((link) => link.isCurrent === true)?.href ?? null;
}

/**
 * A link marked as chosen where its section selects it, whose typeahead text carries its detail too, since two entries
 * can share a label, as two teams of one name do.
 */
function LinkItem({ link, size }: { link: MenuLink; size: Size }) {
  const detail = link.detail === undefined ? undefined : textOf(link.detail);
  return (
    <MenuItem
      id={link.href}
      // The address tells React Aria the entry is a link; Next's link draws its anchor, so the entry navigates
      // on the client and prefetches as the kit's other links do, where React Aria's own anchor loads a document.
      href={link.href}
      render={(props) =>
        "href" in props ? (
          <NavigationLink
            {...props}
            href={link.href}
            replace={link.replace}
          />
        ) : (
          // The other half of `render`'s type, an entry without an address, which this one never is.
          <div {...props} />
        )
      }
      textValue={detail === undefined ? textOf(link.label) : `${textOf(link.label)} ${detail}`}
      data-kit-focus="option"
      // A two-line entry grows past the one line's height.
      className={`${menuEntry({ size, class: link.detail === undefined ? "" : "h-auto" })} ${entryMark({ mark: "chosen" })}`}>
      {({ isSelected }) => (
        <Entry
          label={textOf(link.label)}
          detail={detail}
          isChosen={isSelected}
        />
      )}
    </MenuItem>
  );
}

/** A list of links in its own menu: the desktop submenu, or the phone's second sheet after „Zurück“. */
function LinkList({ label, links, size, onBack }: { label: Copy; links: ReadonlyArray<MenuLink>; size: Size; onBack?: () => void }) {
  const key = useCurrent(links);
  return (
    <AriaMenu
      aria-label={label}
      data-kit-focus
      className="grid gap-1">
      {/* „Zurück“ stands outside the links' section, so it is no choice among them. */}
      {onBack !== undefined && (
        <MenuItem
          textValue={COPY.shared.back}
          shouldCloseOnSelect={false}
          onAction={onBack}
          data-kit-focus="option"
          className={item({ size })}>
          <Entry
            label={COPY.shared.back}
            back
          />
        </MenuItem>
      )}
      <MenuSection
        aria-label={label}
        className="grid gap-1"
        selectionMode={key === null ? "none" : "single"}
        selectedKeys={key === null ? [] : [key]}>
        {links.map((link) => (
          <LinkItem
            key={link.href}
            link={link}
            size={size}
          />
        ))}
      </MenuSection>
    </AriaMenu>
  );
}

/**
 * A record's entry: the figure in a column of its own, then the label slot naming the entry, the name with its marks
 * and the fact at the end, and the reason under them where it is locked.
 */
function RecordEntry({ entry }: { entry: Extract<MenuEntry, { kind: "record" }> }) {
  const words = nameWithChips();
  return (
    <span className="flex min-w-0 flex-1 items-center gap-3 py-1">
      <span className="w-6 shrink-0 text-end font-numeric font-normal text-fg-muted">
        {entry.figure !== undefined && entry.figure !== null && formatNumber(entry.figure)}
      </span>
      <span className="grid min-w-0 flex-1">
        <Text
          slot="label"
          className="flex min-w-0 items-center gap-2">
          {/* Word spaces between the parts, which the flex row draws nothing of, so the name reads them as words. */}
          <span className={words.line({ class: "flex-1" })}>
            <span className={words.head()}>
              <span className={words.name()}>{textOf(entry.label)}</span>
              {entry.mark !== undefined && " "}
              {entry.mark !== undefined && <RolleMark {...entry.mark} />}
            </span>
            {entry.chip !== undefined && " "}
            {entry.chip !== undefined && <Chip {...entry.chip} />}
          </span>
          {entry.end !== undefined && " "}
          {entry.end !== undefined && <span className="ms-auto shrink-0 ps-3 font-normal text-fg-muted">{textOf(entry.end)}</span>}
        </Text>
        {entry.locked !== undefined && (
          <Text
            slot="description"
            className="text-xs font-normal text-fg-muted">
            {entry.locked}
          </Text>
        )}
      </span>
    </span>
  );
}

function Group({
  label,
  group,
  size,
  onOpenSubmenu,
}: {
  label: Copy;
  group: ReadonlyArray<MenuEntry> | MenuGroup;
  size: Size;
  onOpenSubmenu: (entry: number) => void;
}) {
  const entries = entriesIn(group);
  const head = "head" in group ? group.head : undefined;
  const key = useCurrent(entries.flatMap((entry) => (entry.kind === "link" ? [entry] : [])));

  return (
    <MenuSection
      // A section without a head is named by the menu's own label, as React Aria asks of every section without one.
      aria-label={head === undefined ? label : undefined}
      className="grid gap-1"
      selectionMode={key === null ? "none" : "single"}
      selectedKeys={key === null ? [] : [key]}>
      {head !== undefined && <Header className={smallCaps({ class: "flex h-8 items-center px-3" })}>{head}</Header>}
      {entries.map((entry, index) => {
        if (entry.kind === "record") {
          const isLocked = entry.locked !== undefined;
          return (
            <MenuItem
              key={entry.id}
              id={entry.id}
              textValue={textOf(entry.label)}
              shouldCloseOnSelect={!isLocked}
              onAction={isLocked ? undefined : entry.onAction}
              data-kit-focus="option"
              className={item({ size, grows: true, locked: isLocked })}>
              <RecordEntry entry={entry} />
            </MenuItem>
          );
        }
        if (entry.kind === "link") {
          return (
            <LinkItem
              key={entry.href}
              link={entry}
              size={size}
            />
          );
        }
        if (entry.kind === "action") {
          return (
            <MenuItem
              key={entry.label}
              textValue={entry.label}
              onAction={entry.onAction}
              data-kit-focus="option"
              className={item({ size, tone: entry.tone })}>
              <Entry label={entry.label} />
            </MenuItem>
          );
        }
        if (entry.kind === "locked") {
          return (
            <MenuItem
              key={entry.label}
              textValue={entry.label}
              shouldCloseOnSelect={false}
              data-kit-focus="option"
              // Grows past the one line's height by its reason, and shows no pointing hand: it does nothing.
              className={item({ size, class: "h-auto cursor-default text-fg-muted" })}>
              <Entry
                label={entry.label}
                detail={entry.reason}
                wraps
              />
            </MenuItem>
          );
        }
        const opener = (
          <MenuItem
            key={entry.label}
            textValue={entry.label}
            // On a phone the entry opens a second sheet over the first, so the menu stays open.
            shouldCloseOnSelect={size === "desktop"}
            onAction={size === "phone" ? () => onOpenSubmenu(index) : undefined}
            data-kit-focus="option"
            className={item({ size })}>
            <Entry
              label={entry.label}
              hasMore
            />
          </MenuItem>
        );
        if (size === "phone") {
          return opener;
        }
        return (
          <SubmenuTrigger key={entry.label}>
            {opener}
            <Popover
              data-kit-focus
              className={surface()}>
              <LinkList
                label={entry.label}
                links={entry.links}
                size={size}
              />
            </Popover>
          </SubmenuTrigger>
        );
      })}
    </MenuSection>
  );
}

function Head({ head, size }: { head: NonNullable<MenuProps["head"]>; size: Size }) {
  return (
    // Capped on desktop, where the popover is as wide as its longest line and a sentence would never wrap.
    <div className={size === "desktop" ? "grid max-w-72 px-3 py-2 text-sm" : "grid px-3 pt-3 pb-2 text-base"}>
      {head.name !== undefined && <span className="truncate font-semibold">{head.name.record}</span>}
      {head.line !== undefined && <span className="text-xs text-fg-muted">{head.line}</span>}
      <span className="font-numeric text-xs wrap-anywhere text-fg-muted">{textOf(head.detail)}</span>
    </div>
  );
}

function Entries({
  label,
  groups,
  size,
  onOpenSubmenu,
}: {
  label: Copy;
  groups: MenuProps["groups"];
  size: Size;
  onOpenSubmenu: (group: number, entry: number) => void;
}) {
  return (
    <AriaMenu
      aria-label={label}
      data-kit-focus
      className="grid gap-1">
      {groups.flatMap((entries, group) => {
        const before = groups[group - 1];
        return [
          ...(before !== undefined && !("head" in before && "head" in entries)
            ? [
                <Separator
                  key={`separator-${group}`}
                  className="my-1 border-t border-border"
                />,
              ]
            : []),
          <Group
            key={`group-${group}`}
            label={label}
            group={entries}
            size={size}
            onOpenSubmenu={(entry) => onOpenSubmenu(group, entry)}
          />,
        ];
      })}
    </AriaMenu>
  );
}

/**
 * The row at the menu's foot, under a hairline and outside React Aria's menu, whose keyboard model it leaves
 * whole: the words at the start name what the control at the end sets.
 */
function Foot({ foot: row, size }: { foot: NonNullable<MenuProps["foot"]>; size: Size }) {
  return (
    <div className={foot({ size })}>
      <span className="font-medium text-fg">{row.label}</span>
      {row.control}
    </div>
  );
}

/** Choosing among actions: on desktop a submenu opens beside it, and on a phone a second sheet led by „Zurück“. */
export function Menu({
  label,
  trigger,
  head,
  groups,
  placement,
  align = "start",
  beside = false,
  belowTrigger = false,
  width = "content",
  foot: row,
}: MenuProps) {
  const [isOpen, setOpen] = useOpenUntilHidden();
  // The submenu last opened stays mounted while its sheet leaves, so its exit can run.
  const [submenu, setSubmenu] = useState<{ group: number; entry: number } | null>(null);
  const [isSubmenuOpen, setSubmenuOpen] = useState(false);
  const isDesktop = useDesktop();
  const opened = submenu === null ? undefined : groups[submenu.group];
  const shown = submenu === null || opened === undefined ? undefined : entriesIn(opened)[submenu.entry];

  return (
    <MenuTrigger
      isOpen={isOpen}
      onOpenChange={(next) => {
        setOpen(next);
        setSubmenuOpen(false);
      }}>
      {trigger}
      {isDesktop ? (
        <Popover
          placement={
            beside
              ? placement === "above"
                ? "end bottom"
                : "end top"
              : align === "center"
                ? placement === "above"
                  ? "top"
                  : "bottom"
                : `${placement === "above" ? "top" : "bottom"} ${align}`
          }
          // 4 px from its trigger; beside a rail part, 4 px beyond the rail's 12-px inset and its edge, as the tooltip.
          offset={beside ? 16 : 4}
          data-kit-focus
          className={surface(beside ? "content" : width)}>
          {head !== undefined && (
            <Head
              head={head}
              size="desktop"
            />
          )}
          <Entries
            label={label}
            groups={groups}
            size="desktop"
            onOpenSubmenu={() => undefined}
          />
          {row !== undefined && (
            <Foot
              foot={row}
              size="desktop"
            />
          )}
        </Popover>
      ) : (
        <SheetFrame
          label={label}
          belowTrigger={belowTrigger}>
          {head !== undefined && (
            <Head
              head={head}
              size="phone"
            />
          )}
          <Entries
            label={label}
            groups={groups}
            size="phone"
            onOpenSubmenu={(group, entry) => {
              setSubmenu({ group, entry });
              setSubmenuOpen(true);
            }}
          />
          {row !== undefined && (
            <Foot
              foot={row}
              size="phone"
            />
          )}
          {shown?.kind === "submenu" && (
            <SheetFrame
              label={shown.label}
              isOpen={isSubmenuOpen}
              onOpenChange={setSubmenuOpen}>
              {/* The trigger's menu props belong to the first sheet's list; a chosen link here still
                  closes the whole menu through the root trigger's state. */}
              <MenuContext value={null}>
                <LinkList
                  label={shown.label}
                  links={shown.links}
                  size="phone"
                  onBack={() => setSubmenuOpen(false)}
                />
              </MenuContext>
            </SheetFrame>
          )}
        </SheetFrame>
      )}
    </MenuTrigger>
  );
}
