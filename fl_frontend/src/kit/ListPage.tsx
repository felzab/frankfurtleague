import { Callout } from "./Callout";
import { Card, CardActRow } from "./Card";
import { CardGrid } from "./CardGrid";
import { CopyButton } from "./CopyButton";
import { Dialog } from "./Dialog";
import { actLabel } from "./dialogAct";
import { ActScope } from "./DialogOverlay";
import { EmptyBox, sentenceOf } from "./EmptyState";
import { Filters } from "./Filters";
import { Link, Run } from "./Link";
import { ListCard, ListQueryScope, ListSearchField, ListSpiele, ListTable, ListTiles } from "./ListTable";
import { RailPage } from "./RailFrame";
import { SeatRows } from "./SeatRows";
import { Tabs } from "./Tabs";
import { TeamHead } from "./TeamHead";
import { ToolbarMenu } from "./ToolbarMenu";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { Route } from "next";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import type { CalloutProps } from "./Callout";
import type { CardActRowProps } from "./Card";
import type { DialogAct } from "./dialogAct";
import type { EmptyStateProps } from "./EmptyState";
import type { Filter } from "./Filters";
import type { ProseText } from "./Link";
import type { ListMore, ListSearch } from "./ListTable";
import type { RailPageHead } from "./RailFrame";
import type { SeatRow } from "./SeatRows";
import type { SpielRowProps } from "./SpielRow";
import type { TableBody, TableHead } from "./Table";
import type { SchoolTile } from "./TileGrid";

/** The matchday tabs, each with its matches, and the tab the server chose. */
type SpieltagTabs = {
  label: Copy;
  selectedKey: string;
  tabs: ReadonlyArray<{ id: string; label: Copy; panel: ReactNode }>;
};

/**
 * A table's rows and how a list past one read's cap reaches the rest, or the table a client page draws where its rows
 * open a dialog of the page.
 */
type TableContent = { table: TableBody; more?: ListMore } | { drawn: ReactElement };

export type SpieltageContent = {
  /** The matchday tabs; `null` while the season has no matchday yet. */
  tabs: SpieltagTabs | null;
  /** Why there is no matchday to show, standing in the tabs' place. */
  empty: EmptyStateProps;
};

/** Open work, one card per kind in its order of reading, every card drawn every day, one with nothing waiting saying so. */
type CardsContent = {
  /** The team whose own Übersicht this is, heading the cards. */
  team?: ComponentProps<typeof TeamHead>;
  cards: ReadonlyArray<{
    id: string;
    title: Copy;
    /**
     * The page listing the card's records in full, where they have no page each, such as a team's registrations: the
     * card's title links it once, and its rows open nothing.
     */
    href?: Route;
    /** The one line under the title, such as from which day a team's registrations are late. */
    line?: Words;
    rows: ReadonlyArray<CardActRowProps & { id: string }>;
  }>;
  /** People the record names beside its seats, such as a team's referees: a card before the seats. */
  roster?: Roster;
  /**
   * Who holds the seats of the record the work belongs to, such as a team's on its own Übersicht: the last card, which
   * only shows them, so a seat carries no act.
   */
  seats?: {
    title: Copy;
    rows: ReadonlyArray<Omit<SeatRow, "acts">>;
    /** One plain line under the seats, its short head before its sentence, such as where the seats' people turn on a match's day. */
    foot?: { title: Copy; text: ProseText };
  };
};

/**
 * A card of people rather than open work, so it counts nobody and lists everyone, its act standing under them whether
 * or not it holds any.
 */
type Roster = {
  title: Copy;
  rows: ReadonlyArray<Pick<CardActRowProps, "name" | "chip" | "line"> & { id: string }>;
  /** The trigger of the dialog adding one, a secondary button. */
  act: ReactElement;
};

// Ruled off from the rows above it, or, with no rows, unruled as the empty line's own row, as an empty seat stands.
const rosterFoot = tv({
  base: "grid justify-items-start gap-2 px-4 py-3",
  variants: { alone: { false: "border-t border-border" } },
});

function RosterCard({ title, rows, act }: Roster) {
  return (
    <Card title={title}>
      {rows.map(({ id, ...row }) => (
        <CardActRow
          key={id}
          {...row}
        />
      ))}
      <div className={rosterFoot({ alone: rows.length === 0 })}>
        {rows.length === 0 && <p className="text-base text-fg-muted lg:text-sm">{sentenceOf({ kind: "none", plural: title })}</p>}
        {act}
      </div>
    </Card>
  );
}

/** Matches the filters left, each with the words the search narrows them by. */
type SpieleContent = { spiele: ReadonlyArray<{ row: SpielRowProps & { id: string }; words: string }>; empty: EmptyStateProps };

/** Clubs the filters left as school tiles, each with the words the search narrows them by. */
type TilesContent = { tiles: ReadonlyArray<{ tile: SchoolTile; words: string }>; empty: EmptyStateProps };

type ListContent =
  | {
      kind: "table";
      /** The search field's name, where the list is long enough that typing beats scrolling. */ search?: ListSearch;
      head: TableHead;
      content: Promise<TableContent>;
    }
  | {
      kind: "drawn";
      /** A search the page answers itself, its text in the address. */
      search?: ListSearch & Required<Pick<ListSearch, "address">>;
      /** What the page draws from its read, its empty state included, so a page drawing no client block ships none of its code. */
      content: Promise<ReactElement>;
    }
  | {
      kind: "spieltage";
      content: Promise<SpieltageContent>;
    }
  | {
      kind: "cards";
      content: Promise<CardsContent>;
    }
  | {
      kind: "spiele";
      search: ListSearch;
      content: Promise<SpieleContent>;
    }
  | {
      kind: "tiles";
      search: ListSearch;
      content: Promise<TilesContent>;
    };

/**
 * A page's cards: side by side in the grid, or a lone one at the content's width, beside which the grid's second column
 * would stand empty.
 */
function Cards({ boxes, children }: { boxes: number; children: ReactNode }) {
  return boxes === 1 ? children : <CardGrid>{children}</CardGrid>;
}

const cardStack = tv({ base: "grid content-start gap-6" });

/**
 * Cards in two fixed columns, each stacking its own, so a folding card moves only those under it and none across; a
 * column holding no card is not drawn.
 */
export function CardStacks({ left, right }: { left: readonly ReactElement[]; right: readonly ReactElement[] }) {
  return (
    <Cards boxes={[left, right].filter((stack) => stack.length > 0).length}>
      {left.length > 0 && <div className={cardStack()}>{left}</div>}
      {right.length > 0 && <div className={cardStack()}>{right}</div>}
    </Cards>
  );
}

/** The tab row, and under it the chosen matchday's matches alone: the other matchdays' matches never reach the page. */
function Spieltage({ label, selectedKey, tabs }: SpieltagTabs) {
  return (
    <Tabs
      label={label}
      selectedKey={selectedKey}
      tabs={tabs.map((tab) => ({ id: tab.id, label: tab.label }))}>
      {tabs.find((tab) => tab.id === selectedKey)?.panel}
    </Tabs>
  );
}

async function FiltersOnceRead({ filters }: { filters: Promise<ReadonlyArray<Filter>> }) {
  return <Filters filters={await filters} />;
}

/**
 * A record created where its list shows, locked on its trigger rather than the dialog's send, the lock omitted from each
 * of `DialogAct`'s two shapes so a touched act still demands its dry run.
 */
export type ListCreate = DialogAct extends infer Act ? (Act extends DialogAct ? Omit<Act, "locked"> & { locked?: Copy } : never) : never;

type SplitCreate = ListCreate & { more?: readonly ListCreate[] };

/**
 * An act at the toolbar row's end, its button opening the dialog over the list: the create act, or as `side` the second
 * act before it, a secondary button.
 */
function ToolbarAct({ act: { locked, ...act }, side = false }: { act: ListCreate; side?: boolean }) {
  return (
    <Dialog
      {...act}
      trigger={{
        variant: side ? "secondary" : "primary",
        ...(side ? {} : { leadingIcon: "create" }),
        label: actLabel(act.act),
        ...(locked === undefined ? {} : { locked }),
      }}
    />
  );
}

/** A toolbar act as stated or as the read words it, `locked` while the list as read, or the reader's role, shuts it. */
async function ToolbarActOnceRead({ act, side = false }: { act: SplitCreate | Promise<SplitCreate>; side?: boolean }) {
  const { more, ...main } = await act;
  return more === undefined ? (
    <ToolbarAct
      act={main}
      side={side}
    />
  ) : (
    <ToolbarMenu
      main={main}
      more={more}
    />
  );
}

/**
 * The toolbar's row, its parts lined up by their bottoms, since a filter's label stands over its field and centring
 * would lift the search field by half the label's line.
 */
const toolbarRow = tv({ base: "flex flex-wrap items-end gap-3" });

function ToolbarActs({ children }: { children: ReactNode }) {
  return <div className="ms-auto flex flex-wrap items-center justify-end gap-3">{children}</div>;
}

/**
 * A page acting on the list as a whole, such as the Sammel-Zusage: a secondary link at the toolbar row's end, its words
 * stated with the list and its address read with it, `null` where the list holds nothing it could act on.
 */
type ListLink = { label: Copy; href: Promise<Route | null> };

/** What the button puts on the clipboard, `null` where the read holds nothing to copy. */
type ListCopy = ComponentProps<typeof CopyButton> | null;

async function CopyOnceRead({ copy }: { copy: Promise<ListCopy> }) {
  const read = await copy;
  return read !== null && <CopyButton {...read} />;
}

async function LinkOnceRead({ link }: { link: ListLink }) {
  const href = await link.href;
  return (
    href !== null && (
      <Link
        href={href}
        placement="button"
        look="secondary"
        label={link.label}
      />
    )
  );
}

/** A count the list as read is held to, such as a squad against its cap, muted at the height of the search field beside it. */
async function CountOnceRead({ count }: { count: Copy | Promise<Copy> }) {
  return <p className="flex h-8 items-center font-numeric text-sm text-fg-muted pointer-coarse:h-10">{await count}</p>;
}

async function CalloutOnceRead({ callout }: { callout: CalloutProps | Promise<CalloutProps | null> }) {
  const read = await callout;
  return read !== null && <Callout {...read} />;
}

async function ListBody({ list }: { list: ListContent }) {
  switch (list.kind) {
    case "table": {
      const content = await list.content;
      // A server component hands a client element across its boundary, never a function such as a row's `onOpen`.
      if ("drawn" in content) return content.drawn;
      const { table, more } = content;
      return (
        <ListTable
          table={{ ...list.head, ...table }}
          more={more}
        />
      );
    }
    case "drawn":
      return list.content;
    case "spieltage": {
      const { tabs, empty } = await list.content;
      return tabs === null ? <EmptyBox {...empty} /> : <Spieltage {...tabs} />;
    }
    case "cards": {
      const { team, cards, roster, seats } = await list.content;
      return (
        <>
          {team !== undefined && <TeamHead {...team} />}
          <Cards boxes={cards.length + (roster === undefined ? 0 : 1) + (seats === undefined ? 0 : 1)}>
            {cards.map((entry) => (
              <ListCard
                key={entry.id}
                title={entry.title}
                {...(entry.href === undefined ? {} : { href: entry.href })}
                {...(entry.line === undefined ? {} : { line: entry.line })}
                rows={entry.rows}
              />
            ))}
            {roster !== undefined && <RosterCard {...roster} />}
            {seats !== undefined && (
              <Card title={seats.title}>
                <SeatRows
                  label={seats.title}
                  rows={seats.rows}
                  bare
                />
                {seats.foot !== undefined && (
                  <p className="border-t border-border px-4 py-3 text-sm text-fg-muted">
                    {seats.foot.title} <Run text={seats.foot.text} />
                  </p>
                )}
              </Card>
            )}
          </Cards>
        </>
      );
    }
    case "spiele": {
      const { spiele, empty } = await list.content;
      return (
        <ListSpiele
          spiele={spiele}
          empty={empty}
        />
      );
    }
    case "tiles": {
      const { tiles, empty } = await list.content;
      return (
        <ListTiles
          tiles={tiles}
          empty={empty}
        />
      );
    }
  }
}

/** The list template: one toolbar row of search, filters and acts over the list, drawn by its kind. */
export function ListPage({
  head,
  filters,
  create,
  side,
  copy,
  link,
  count,
  callout,
  list,
}: {
  head: RailPageHead;
  /** A box under the title saying a state or where to turn, stated or read with the list, a read `null` drawing none. */
  callout?: CalloutProps | Promise<CalloutProps | null>;
  /** The filter block, its choices and their values read with the list, as Teams' groups are. */
  filters?: Promise<ReadonlyArray<Filter>>;
  /** A record created where its list shows, read with the list where what it makes, or whether it stands, is the list's to say. */
  create?: SplitCreate | Promise<SplitCreate>;
  /**
   * A second act on the list as a whole, a secondary button before the create act, such as Administratoren's handover:
   * stated or read as the create act is, and shown to every reader, locked with its reason for one it does not serve.
   */
  side?: ListCreate | Promise<ListCreate>;
  /** A text of the list as a whole to hand on, such as a team's registration link. */
  copy?: Promise<ListCopy>;
  link?: ListLink;
  /** A count the list is held to, stated or read with the list, at the toolbar row's start. */
  count?: Copy | Promise<Copy>;
  list: ListContent;
}) {
  const search = "search" in list ? list.search : undefined;
  const hasToolbar =
    count !== undefined ||
    search !== undefined ||
    filters !== undefined ||
    create !== undefined ||
    side !== undefined ||
    copy !== undefined ||
    link !== undefined;

  return (
    <RailPage {...head}>
      {/* A list searched on the server opens on the search its address holds. */}
      <ListQueryScope initial={search?.address?.value}>
        {/* A row's act that removes its row leaves the focus on the list's first control, the toolbar's where it has one. */}
        <ActScope>
          {callout !== undefined && <CalloutOnceRead callout={callout} />}
          {/* One toolbar row: the search at a reading width, the filters beside it, the create act at the row's
            end; on a phone the search keeps the width and the buttons share the next line. */}
          {hasToolbar && (
            <div className={toolbarRow()}>
              {count !== undefined && <CountOnceRead count={count} />}
              {search !== undefined && <ListSearchField {...search} />}
              {filters !== undefined && <FiltersOnceRead filters={filters} />}
              {(copy !== undefined || side !== undefined || create !== undefined) && (
                <ToolbarActs>
                  {copy !== undefined && <CopyOnceRead copy={copy} />}
                  {side !== undefined && (
                    <ToolbarActOnceRead
                      act={side}
                      side
                    />
                  )}
                  {create !== undefined && <ToolbarActOnceRead act={create} />}
                </ToolbarActs>
              )}
              {link !== undefined && (
                <div className="ms-auto">
                  <LinkOnceRead link={link} />
                </div>
              )}
            </div>
          )}
          <ListBody list={list} />
        </ActScope>
      </ListQueryScope>
    </RailPage>
  );
}
