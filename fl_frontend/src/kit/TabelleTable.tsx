import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { formatOrdinal } from "@/core/format";

import { cardHover, nameWithChips, rowHeight, stacked, tableBase } from "./cardStyles";
import { Chip } from "./Chip";
import { CutRow, CutText } from "./CutText";
import { EmptyState } from "./EmptyState";
import { Link } from "./Link";
import { Picture } from "./Picture";
import { RecordFigures } from "./RecordFigures";
import { RowEnd } from "./RowEnd";
import { TargetMark } from "./TargetMark";
import { TeamPlaque } from "./TeamPlaque";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { Route } from "next";
import type { ChipProps } from "./Chip";
import type { EmptyStateProps } from "./EmptyState";
import type { Counts } from "./RecordFigures";
import type { Plaque } from "./TeamPlaque";

type TabelleColumn = {
  key: string;
  label: Copy;
  strong?: true;
  /** What the column holds, which sets its least width, so its edges stand at one place whatever the rows hold. */
  width?: "count" | "pair" | "marked";
  /** Left out on a phone, a box narrower than 42 rem, or drawn there alone, as „S-U-N“ stands for S, U and N. */
  phone?: "hidden" | "only";
  /** The result the column counts, whose colour its figures take on a phone, as „S-U-N“ sets its own. */
  outcome?: "won" | "drawn" | "lost";
};

/**
 * A figure; a figure with the count of the club's fixtures that ended without a result, which its mark shows; or a
 * club's won, drawn and lost counts in one cell, „3-1-0“.
 */
type TabelleCell = Words | { value: Words; cancelled: number } | { counts: Counts };

export type TabelleTableRow = {
  /** The club's id, and the row's fragment, so a link elsewhere can open the row. */
  id: string;
  name: Words;
  plaque: Plaque;
  logo: string | null;
  href: Route;
  /** Level clubs share a place, and a club that has played no match holds none and shows a dash. */
  platz: number | null;
  /** `level` where level clubs share a qualifying place, which the bracket seeds for none of them until the tie resolves. */
  qualifies?: "settled" | "level";
  /** A club that no longer counts, such as a disqualified one. */
  muted?: boolean;
  /** Where the club stands in the season, such as its exit, which a phone shows in the place's column. */
  chip?: ChipProps;
  /** The row's figures, by column key. */
  cells: Readonly<Record<string, TabelleCell>>;
};

export type TabelleTableProps = {
  label: Copy;
  platzLabel: Copy;
  nameLabel: Copy;
  columns: ReadonlyArray<TabelleColumn>;
  rows: ReadonlyArray<TabelleTableRow>;
  empty: EmptyStateProps;
};

/** The standing's heads and columns, which a page states once, beside each group's rows. */
export type TabelleTableHead = Pick<TabelleTableProps, "platzLabel" | "nameLabel" | "columns">;

/** Each row stays one line at every width, since a phone holds its figures only at less than a list's padding. */
const tabelle = tv({
  extend: tableBase,
  slots: {
    head: "@max-2xl:px-1.5 @max-2xl:text-2xs @max-2xl:tracking-normal",
    // A row a link may point to by its fragment, marked while the address names it.
    // Clipped to itself, since Safari before 27 stretches every row's link over the whole table (WebKit bug 240961).
    row: `kit-target relative ${rowHeight({ form: "fixed" })} ${stacked()} ${cardHover()} [clip-path:inset(0)]`,
    cell: "@max-2xl:px-1.5 @max-2xl:text-xs",
    name: "@max-2xl:px-1.5",
    // The club's name beside its plaque, read but not drawn on a phone, where the logo and the plaque stand for it.
    teamName: "@max-2xl:sr-only",
    // Gone in a box under 20 rem, as on a phone under 354 px, whose figures leave the plaque alone room.
    logo: "flex shrink-0 @max-2xl:me-2 @max-xs:hidden",
    end: "@max-2xl:hidden",
  },
  variants: {
    // The four counts in columns of their own, which the narrowest phones hold only at 4 px a side.
    fourCounts: {
      true: { head: "@max-2xl:px-1", cell: "@max-2xl:px-1", name: "@max-2xl:px-1" },
    },
    align: {
      platz: {
        head: "w-11 text-center @max-2xl:w-7",
        // 2 px a side on a phone, so a departed club's chip is no wider than the column's head and widens nothing.
        cell: "w-11 text-center font-numeric text-fg-muted @max-2xl:w-7 @max-2xl:px-0.5",
      },
      start: { head: "text-start" },
      // Centred, since a head wider than its figures, „Pkt.“ over „4“, reads as their column only centred over them;
      // the tabular figures still line up the digits.
      figure: { head: "text-center", cell: "text-center font-numeric" },
    },
    phone: {
      hidden: { head: "@max-2xl:hidden", cell: "@max-2xl:hidden" },
      only: { head: "@2xl:hidden", cell: "@2xl:hidden" },
    },
    // A column's least width, on its head cell, which sets it for the whole column.
    width: {
      count: { head: "@2xl:min-w-10" },
      pair: { head: "min-w-16 @max-2xl:min-w-13" },
      marked: { head: "min-w-16 @max-2xl:min-w-11" },
    },
    outcome: {
      won: { cell: "@max-2xl:font-semibold @max-2xl:text-success" },
      drawn: { cell: "@max-2xl:font-semibold @max-2xl:text-warn" },
      lost: { cell: "@max-2xl:font-semibold @max-2xl:text-danger" },
    },
    strong: {
      true: { cell: "font-semibold" },
    },
    muted: {
      true: { row: "text-fg-muted" },
    },
    qualifies: {
      // Drawn inside the rank cell, so it takes no width and moves nothing.
      settled: { cell: "shadow-[inset_2px_0_0_var(--brand)]" },
      level: { cell: "shadow-[inset_2px_0_0_var(--border-control)]" },
    },
  },
});

const columnLook = (column: TabelleColumn) => ({ align: "figure", phone: column.phone, width: column.width }) as const;

/**
 * Where a row in the column carries the mark of fixtures that ended without a result, every row keeps the mark's slot
 * at the figure's end and as much room at its start, so the digits line up and stay centred under the head.
 */
function Cell({ cell, slot }: { cell: TabelleCell | undefined; slot: boolean }) {
  if (cell === undefined) return null;
  if (typeof cell === "object" && "counts" in cell) return <RecordFigures counts={cell.counts} />;
  const { value, cancelled } = typeof cell === "object" && "cancelled" in cell ? cell : { value: cell, cancelled: 0 };
  if (!slot) return textOf(value);
  return (
    <span className="inline-block px-2">
      <span className="relative inline-block">
        {textOf(value)}
        {cancelled > 0 && (
          <span
            aria-hidden
            className="absolute end-0 top-0 translate-x-3/4 -translate-y-1/2 text-2xs leading-none font-semibold text-danger">
            {COPY.shared.saisonPages.cancelledMark(cancelled)}
          </span>
        )}
      </span>
      {cancelled > 0 && <span className="sr-only">{COPY.shared.saisonPages.cancelled(cancelled)}</span>}
    </span>
  );
}

/**
 * The cut name's words count nothing towards the column's least width, so the column keeps a floor of its own: the
 * logo, the plaque, their gaps and 3 rem of the name, about what four counts leave it in a box of 42 rem.
 */
function NameCell({ row, fourCounts }: { row: TabelleTableRow; fourCounts: boolean }) {
  const s = tabelle({ fourCounts });
  const name = textOf(row.name);
  const held = nameWithChips({ led: true });
  return (
    <td className={s.name()}>
      <span className="flex min-w-32 items-center gap-2 @max-2xl:min-w-0 @max-2xl:gap-0">
        <span className={s.logo()}>
          <Picture
            kind="team"
            size={24}
            id={row.logo}
          />
        </span>
        <TeamPlaque
          plaque={row.plaque}
          muted={row.muted === true}
        />
        <span className={held.line()}>
          <span className={held.head()}>
            <CutText
              text={name}
              className="min-w-0 truncate">
              <Link
                href={row.href}
                placement="row">
                <span className={s.teamName()}>{name}</span>
              </Link>
            </CutText>
          </span>
          {row.chip !== undefined && (
            <span className={held.chips({ class: "@max-2xl:hidden" })}>
              <Chip {...row.chip} />
            </span>
          )}
        </span>
      </span>
    </td>
  );
}

/** A group's standing in the Tabelle, every row opening its club. */
export function TabelleTable({ label, platzLabel, nameLabel, columns, rows, empty }: TabelleTableProps) {
  // Only a count in a column of its own on a phone names its outcome: „S-U-N“ holds three in one.
  const fourCounts = columns.some((column) => column.outcome !== undefined);
  const s = tabelle({ fourCounts });
  // The columns where some row carries the mark of fixtures that ended without a result.
  const marked = new Set(
    columns
      .filter((column) =>
        rows.some((row) => {
          const cell = row.cells[column.key];
          return typeof cell === "object" && "cancelled" in cell;
        }),
      )
      .map((column) => column.key),
  );
  return (
    <div className="@container w-full overflow-x-auto">
      {rows.length === 0 ? (
        <EmptyState {...empty} />
      ) : (
        <>
          <TargetMark />
          <table
            aria-label={label}
            className={s.sheet()}>
            <thead>
              <tr className={s.headRow()}>
                <th
                  scope="col"
                  className={s.head({ align: "platz" })}>
                  {platzLabel}
                </th>
                <th
                  scope="col"
                  className={s.head({ align: "start" })}>
                  {nameLabel}
                </th>
                {columns.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={s.head(columnLook(column))}>
                    {column.label}
                  </th>
                ))}
                {/* The chevrons' column names nothing, so its head is no header cell. */}
                <td className={s.head({ phone: "hidden" })} />
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  id={row.id}
                  className={s.row({ muted: row.muted === true })}>
                  {/* The club's link stretches over the row, so the pointer never reaches the cut name, and the row gives its tooltip. */}
                  <CutRow>
                    <td className={s.cell({ align: "platz", qualifies: row.qualifies })}>
                      <span className={row.chip === undefined ? undefined : "@max-2xl:hidden"}>
                        {row.platz === null ? COPY.shared.noValue : formatOrdinal(row.platz)}
                      </span>
                      {/* On a phone the chip stands for the place, since beside the plaque a narrow one holds it only on a second line. */}
                      {row.chip !== undefined && (
                        <span className="font-primary @2xl:hidden">
                          <Chip {...row.chip} />
                        </span>
                      )}
                      {/* The edge is a colour alone, which a screen reader hears as these words; the space before them
                          stands in the read text, never beside the centred place. */}
                      {row.qualifies !== undefined && <span className="sr-only"> {COPY.shared.saisonPages.qualifies[row.qualifies]}</span>}
                    </td>
                    <NameCell
                      row={row}
                      fourCounts={fourCounts}
                    />
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={s.cell({ ...columnLook(column), outcome: column.outcome, strong: column.strong === true })}>
                        <Cell
                          cell={row.cells[column.key]}
                          slot={marked.has(column.key)}
                        />
                      </td>
                    ))}
                    <td className={s.end()}>
                      <RowEnd />
                    </td>
                  </CutRow>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
