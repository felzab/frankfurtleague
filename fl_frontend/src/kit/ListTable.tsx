"use client";

import { createContext, useContext, useEffect, useRef, useState, useTransition } from "react";
import { unstable_isUnrecognizedActionError, unstable_rethrow, usePathname, useSearchParams } from "next/navigation";

import { useFilter } from "react-aria/useFilter";

import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";

import { Button } from "./Button";
import { CappedRows } from "./CappedRows";
import { Card, CardActRow } from "./Card";
import { ActScope } from "./DialogOverlay";
import { isEdgeRefusal } from "./edgeRefusal";
import { EmptyBox, EmptyState, sentenceOf } from "./EmptyState";
import { StatusLine } from "./FieldParts";
import { SearchField } from "./SearchField";
import { SpielList } from "./SpielRow";
import { Table } from "./Table";
import { SchoolTiles } from "./TileGrid";
import { useNavigate } from "./WholePage";

import type { ActionAnswer } from "@/core/action";
import type { Copy, Words } from "@/core/copy";
import type { Route } from "next";
import type { ReactNode } from "react";
import type { CardActRowProps } from "./Card";
import type { Clear, EmptyStateProps } from "./EmptyState";
import type { SpielRowProps } from "./SpielRow";
import type { TableProps, TableRow } from "./Table";
import type { SchoolTile } from "./TileGrid";

/** One page of a list past one read's cap, and where the next starts, or `null` where none follows. */
export type ListPageOfRows = { rows: ReadonlyArray<TableRow>; cursor: string | null };

/** What one read asks for: the search text and where the page starts, beside the values `carry` names. */
type ListRequest = { query: string; cursor: string | null; [carried: string]: string | null };

/**
 * How a list past one read's cap reaches its other rows: the server reads the next 50 after a cursor, inside the search
 * the page read from its address.
 */
export type ListMore = {
  /** Where the next page starts after the rows the page was served with; `null` where none follows. */
  cursor: string | null;
  /** The search the served rows answer, as the page read it from its address, empty for none: a later page stays inside it. */
  query: string;
  /** The page's filter values, sent beside every `load`'s request under these names, so a read stays inside them. */
  carry?: Readonly<Record<string, string>>;
  /** A server action, so it answers what the builder does. */
  load: (request: ListRequest) => Promise<ActionAnswer<ListPageOfRows>>;
};

/**
 * How long typing rests before a search is said to a screen reader or enters the address, since a page read per
 * keystroke would read the whole list for every letter.
 */
const SEARCH_PAUSE_MS = 300;

/**
 * A page of the list, or why it is not there; a read writes nothing, so a throw leaves the page as it stands rather
 * than reading it again as a form does, which would take the rows drawn so far away.
 */
async function pageOf({ carry, load }: ListMore, request: ListRequest): Promise<ActionAnswer<ListPageOfRows>> {
  try {
    return await load({ ...carry, ...request });
  } catch (thrown) {
    // A redirect or a not-found is how the action leads on; React hands it to Next's boundary.
    unstable_rethrow(thrown);
    if (isEdgeRefusal(thrown)) return { ok: false, reason: COPY.shared.failure.tooManyAttempts };
    // An action Next does not recognise means a newer build serves the page, which the stale line says as a form's does.
    if (unstable_isUnrecognizedActionError(thrown)) return { ok: false, reason: COPY.shared.failure.stale };
    return { ok: false, reason: COPY.shared.failure.unexpected };
  }
}

/**
 * The search field over a list: a list read whole is searched over its rows' names or `words`, and one past a read's
 * cap on the server, which decides what it reads.
 */
export type ListSearch = {
  label: Copy;
  /** The bound the server's search publishes, past which the read refuses the text. */
  maxLength?: number;
  /**
   * The address parameter a list searched on the server reads its search from, and its value, which the typed text
   * replaces once typing pauses, so a reload and a shared link keep the search.
   */
  address?: { name: string; value: string };
};

/**
 * Whether words hold what is typed, case and accents aside, as a combo box filters, though German rules keep an umlaut
 * a letter of its own, so „grun“ finds no „Grün“.
 */
const useWordsHold = () => useFilter({ sensitivity: "base" }).contains;

/** What a search over a list read whole leaves: the items whose words hold what is typed, and every item while nothing is. */
function searched<Item>(
  items: ReadonlyArray<Item>,
  query: string,
  wordsOf: (item: Item) => string,
  hold: (words: string, typed: string) => boolean,
) {
  const wanted = query.trim();
  return {
    isSearching: wanted !== "",
    shown: wanted === "" ? items : items.filter((item) => hold(wordsOf(item), wanted)),
  };
}

const rowWords = (row: { name: Words; words?: string }) => row.words ?? textOf(row.name);

/** The sentence a list's box draws once a search finds none of its rows. */
const noneFound = (empty: EmptyStateProps | Clear) => sentenceOf(empty.kind === "clear" ? empty : { ...empty, kind: "search" });

/**
 * What a screen reader hears of a search once the typing rests, standing empty from the first render, since a region
 * drawn together with its first words is not reliably heard.
 */
export function SearchStatus({
  count,
  empty,
  served,
}: {
  count: number | null;
  empty: EmptyStateProps | Clear;
  /** The search a list searched on the server answers, whose count is said only once it is the text typed. */
  served?: string;
}) {
  const { query } = useContext(ListQuery);
  const typed = query.trim();
  const isAnswered = count !== null && typed !== "" && (served === undefined || served === typed);
  const sentence = !isAnswered ? null : count === 0 ? noneFound(empty) : COPY.shared.searchCount(count);
  const [said, setSaid] = useState<Copy | null>(null);
  useEffect(() => {
    const pause = setTimeout(() => setSaid(sentence), SEARCH_PAUSE_MS);
    return () => clearTimeout(pause);
  }, [query, sentence]);
  return (
    <p
      role="status"
      className="sr-only">
      {said}
    </p>
  );
}

/**
 * The list template's matches, each with the words a visitor may search it by, searched by the text its scope
 * holds; a search that empties the list says so.
 */
export function ListSpiele({
  spiele,
  empty,
}: {
  spiele: ReadonlyArray<{ row: SpielRowProps & { id: string }; words: string }>;
  empty: EmptyStateProps;
}) {
  const { query } = useContext(ListQuery);
  const hold = useWordsHold();
  const { isSearching, shown } = searched(spiele, query, (spiel) => spiel.words, hold);
  return (
    <>
      {shown.length === 0 ? (
        <EmptyBox {...(isSearching ? { ...empty, kind: "search" } : empty)} />
      ) : (
        <SpielList
          // The search lists a whole season: more cards in view than a matchday's, none of them likelier than another.
          spiele={shown.map((spiel) => ({ ...spiel.row, prefetch: false }))}
          layout="cards"
        />
      )}
      <SearchStatus
        count={shown.length}
        empty={empty}
      />
    </>
  );
}

/**
 * The list template's school tiles, each with the words a visitor may search it by, searched by the text its
 * scope holds; a search that empties the list says so.
 */
export function ListTiles({ tiles, empty }: { tiles: ReadonlyArray<{ tile: SchoolTile; words: string }>; empty: EmptyStateProps }) {
  const { query } = useContext(ListQuery);
  const hold = useWordsHold();
  const { isSearching, shown } = searched(tiles, query, (tile) => tile.words, hold);
  return (
    <>
      {shown.length === 0 ? (
        <EmptyBox {...(isSearching ? { ...empty, kind: "search" } : empty)} />
      ) : (
        <SchoolTiles schools={shown.map((tile) => tile.tile)} />
      )}
      <SearchStatus
        count={shown.length}
        empty={empty}
      />
    </>
  );
}

/** A card of open work on the list template, its first five rows shown and the rest a press away. */
export function ListCard({
  title,
  href,
  line,
  rows,
}: {
  title: Copy;
  /** The page listing the card's records in full, which its title links. */
  href?: Route;
  /** The one line under the title, such as from which day a team's registrations are late. */
  line?: Words;
  rows: ReadonlyArray<CardActRowProps & { id: string }>;
}) {
  return (
    // A row's act that resolves its row leaves the focus on the card's first control.
    <ActScope>
      <Card
        title={title}
        {...(href === undefined ? {} : { href })}
        {...(line === undefined ? {} : { line })}
        count={rows.length}>
        {rows.length === 0 ? (
          <EmptyState kind="clear" />
        ) : (
          <CappedRows
            rows={rows.map(({ id, ...row }) => (
              <CardActRow
                key={id}
                {...row}
              />
            ))}
          />
        )}
      </Card>
    </ActScope>
  );
}

/** What is typed into a list's search field, shared by the field in the toolbar and the list under it. */
const ListQuery = createContext<{ query: string; setQuery: (query: string) => void }>({ query: "", setQuery: () => undefined });

/**
 * A list's search text, held around its toolbar and its list, starting from `initial`, the search a list searched on
 * the server read from its address.
 */
export function ListQueryScope({ children, initial = "" }: { children: ReactNode; initial?: string }) {
  const [query, setQuery] = useState(initial);
  const [read, setRead] = useState(initial);
  // A page read with another search, by Back or a shared link, shows it in the field; the page answering the text
  // typed leaves the field as typed, its outer spaces included.
  if (initial !== read) {
    setRead(initial);
    if (initial !== query.trim()) setQuery(initial);
  }
  return <ListQuery value={{ query, setQuery }}>{children}</ListQuery>;
}

function SearchBox({ label, maxLength, onChange }: Omit<ListSearch, "address"> & { onChange: (query: string) => void }) {
  const { query } = useContext(ListQuery);
  return (
    <div className="w-full lg:max-w-96 lg:flex-1">
      <SearchField
        label={label}
        value={query}
        onChange={onChange}
        maxLength={maxLength}
      />
    </div>
  );
}

/**
 * A search field whose typed text replaces the address's parameter once typing pauses, and only typing navigates, so a
 * page read with another search never sends one back.
 */
function AddressSearchField({ address: { name, value }, ...field }: ListSearch & { address: { name: string; value: string } }) {
  const { setQuery } = useContext(ListQuery);
  const navigate = useNavigate();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(pause.current), []);
  const replace = (wanted: string) => {
    const next = new URLSearchParams(searchParams);
    if (wanted === "") next.delete(name);
    else next.set(name, wanted);
    const search = next.toString();
    navigate(search === "" ? pathname : `${pathname}?${search}`, { replace: true, scroll: false });
  };
  return (
    <SearchBox
      {...field}
      onChange={(typed) => {
        setQuery(typed);
        clearTimeout(pause.current);
        const wanted = typed.trim();
        if (wanted !== value) pause.current = setTimeout(() => replace(wanted), SEARCH_PAUSE_MS);
      }}
    />
  );
}

/** The search field over a list; one searched on the server carries its text in the address. */
export function ListSearchField({ address, ...field }: ListSearch) {
  const { setQuery } = useContext(ListQuery);
  // Apart, so a list searched where it is held reads no search parameters and its page can stay static.
  return address === undefined ? (
    <SearchBox
      {...field}
      onChange={setQuery}
    />
  ) : (
    <AddressSearchField
      {...field}
      address={address}
    />
  );
}

type Shown = {
  /** The rows the page was served with, so a new render of the page starts the list afresh. */
  served: ReadonlyArray<TableRow>;
  rows: ReadonlyArray<TableRow>;
  cursor: string | null;
  /** The line a next page's read that failed left. */
  failure: Copy | null;
};

/**
 * The list template's table and its paging, where a search's or a filter's change is a new render of the page, so it
 * starts from the first page, and a read that fails takes no row away.
 */
export function ListTable({ table, more }: { table: TableProps; more?: ListMore }) {
  const { query } = useContext(ListQuery);
  const hold = useWordsHold();
  // A list past one read's cap is searched by what its rows answer, which the text typed reaches once the page reads it.
  const isSearching = (more === undefined ? query : more.query).trim() !== "";
  const fresh = (): Shown => ({ served: table.rows, rows: table.rows, cursor: more?.cursor ?? null, failure: null });
  const [shown, setShown] = useState<Shown>(fresh);
  const [isLoading, startLoading] = useTransition();

  let current = shown;
  // A new render of the page shows the rows it was served with.
  if (shown.served !== table.rows) {
    current = fresh();
    setShown(current);
  }

  const loadMore = () => {
    if (more === undefined) return;
    const request = { query: more.query, cursor: current.cursor };
    // Emptied first, since the last refusal is none to the read now running.
    setShown((state) => ({ ...state, failure: null }));
    startLoading(async () => {
      const answer = await pageOf(more, request);
      startLoading(() =>
        setShown((state) =>
          // A page read since started the list afresh, and this answer belongs to the rows it replaced.
          state.served !== table.rows
            ? state
            : answer.ok
              ? { ...state, rows: [...state.rows, ...answer.value.rows], cursor: answer.value.cursor }
              : { ...state, failure: answer.reason ?? COPY.shared.failure.unexpected },
        ),
      );
    });
  };

  // A list past one read's cap holds what the server's search answered.
  const rows = more === undefined ? searched(current.rows, query, rowWords, hold).shown : current.rows;
  const failure = current.failure;
  // The rows count the search once they are all of them and no read failed: a failure is said on the list's own status
  // line, and a page with more after it counts not all the search found.
  const isCounted = current.cursor === null && failure === null;

  return (
    <>
      <Table
        {...table}
        rows={rows}
        // A search that emptied the list says so, in the list's own plural; a list of what waits names none, and no
        // search narrows it.
        empty={isSearching && table.empty.kind !== "clear" ? { ...table.empty, kind: "search" } : table.empty}
      />
      <SearchStatus
        count={isCounted ? rows.length : null}
        empty={table.empty}
        served={more?.query}
      />
      {more !== undefined && (
        <div className="flex items-center gap-3">
          {current.cursor !== null && (
            <Button
              variant="secondary"
              label={COPY.shared.loadMore}
              isBusy={isLoading}
              onPress={loadMore}
            />
          )}
          {/* Standing with no button too: a search over the last page fails as any read does. */}
          <StatusLine
            status={failure === null ? null : { tone: "danger", text: failure }}
            placement="row"
          />
        </div>
      )}
    </>
  );
}
