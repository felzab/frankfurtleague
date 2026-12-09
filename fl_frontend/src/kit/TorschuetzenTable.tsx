import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { formatNumber, formatOrdinal } from "@/core/format";
import { SERVER_COPY } from "@/core/serverCopy";

import { cardHover, cardSurface, rowHeight, stacked, tableBase } from "./cardStyles";
import { CutRow, CutText } from "./CutText";
import { Link } from "./Link";
import { RowEnd } from "./RowEnd";
import { TeamPlaque } from "./TeamPlaque";
import { tv } from "./tv";

import type { RecordText, Words } from "@/core/copy";
import type { Route } from "next";
import type { ReactElement } from "react";

export type TorschuetzenRow = {
  platz: number;
  /** A 32-px picture leading the name, its press lifting itself over the row's link. */
  picture: ReactElement;
  name: Words;
  /** The club's page, which the whole row opens; a nameless scorer's row opens nothing. */
  href?: Route;
  nummer: RecordText | null;
  position: RecordText | null;
  team: { name: RecordText; plaque: RecordText };
  tore: number;
};

/** Each row stays one line at every width, a phone's holding the place, the name, the club's plaque and the goals. */
const torschuetzen = tv({
  extend: tableBase,
  slots: {
    head: "@max-2xl:px-1.5 @max-2xl:text-2xs @max-2xl:tracking-normal",
    row: `relative ${rowHeight({ form: "fixed" })} ${stacked()}`,
    cell: "@max-2xl:px-1.5 @max-2xl:text-xs",
    name: "@max-2xl:px-1.5",
    // The name's track may shrink to nothing, so a long name is cut rather than widening the column past its 8 rem.
    nameLine: "grid min-w-32 grid-cols-[2rem_minmax(0,max-content)] items-center gap-x-3",
    team: "flex items-center gap-2",
    // Read but not drawn on a phone, and cut only in a box too narrow for the longest club name beside a scorer's.
    teamName: "truncate @max-4xl:max-w-48 @max-2xl:sr-only",
    end: "@max-2xl:hidden",
  },
  variants: {
    column: {
      platz: { head: "w-11 text-center @max-2xl:w-7", cell: "w-11 text-center font-numeric text-fg-muted @max-2xl:w-7" },
      // The head starts where the names do: 32 px and a gap of 12.
      name: { head: "text-start before:inline-block before:w-11 before:content-['']" },
      nummer: { head: "min-w-12 text-center @max-2xl:hidden", cell: "text-center font-numeric @max-2xl:hidden" },
      position: { head: "min-w-24 text-start @max-2xl:hidden", cell: "@max-2xl:hidden" },
      team: { head: "text-start" },
      tore: { head: "min-w-16 text-center @max-2xl:min-w-11", cell: "text-center font-numeric font-semibold" },
      end: { head: "@max-2xl:hidden" },
    },
    // Clipped to itself, since Safari before 27 stretches every row's link over the whole table (WebKit bug 240961).
    linked: {
      true: { row: `${cardHover()} [clip-path:inset(0)]` },
    },
  },
});

const { column } = SERVER_COPY.saison;

const HEADS = [
  ["platz", column.platz],
  ["name", COPY.shared.name],
  ["nummer", column.nummer],
  ["position", COPY.kader.position],
  ["team", column.team],
  ["tore", COPY.shared.tore],
] as const;

export function TorschuetzenTable({ rows }: { rows: ReadonlyArray<TorschuetzenRow> }) {
  const s = torschuetzen();
  return (
    <div className={cardSurface({ class: "@container w-full overflow-x-auto" })}>
      <table
        aria-label={COPY.spielplan.scorers}
        className={s.sheet()}>
        <thead>
          <tr className={s.headRow()}>
            {HEADS.map(([key, label]) => (
              <th
                key={key}
                scope="col"
                className={s.head({ column: key })}>
                {label}
              </th>
            ))}
            {/* The chevrons' column names nothing, so its head is no header cell. */}
            <td className={s.head({ column: "end" })} />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => {
            const name = textOf(row.name);
            return (
              // By its place in the list, since the read serves no record id.
              <tr
                key={index}
                className={s.row({ linked: row.href !== undefined })}>
                {/* The link stretches over the row, so the pointer never reaches a cut name, and the row gives its tooltip. */}
                <CutRow>
                  <td className={s.cell({ column: "platz" })}>{formatOrdinal(row.platz)}</td>
                  <td className={s.name()}>
                    <span className={s.nameLine()}>
                      {row.picture}
                      <CutText
                        text={name}
                        className="truncate">
                        {row.href === undefined ? (
                          name
                        ) : (
                          <Link
                            href={row.href}
                            placement="row"
                            label={row.name}
                          />
                        )}
                      </CutText>
                    </span>
                  </td>
                  <td className={s.cell({ column: "nummer" })}>{row.nummer?.record}</td>
                  <td className={s.cell({ column: "position" })}>{row.position?.record}</td>
                  <td className={s.cell({ column: "team" })}>
                    <span className={s.team()}>
                      <TeamPlaque plaque={row.team.plaque} />
                      <CutText
                        text={row.team.name.record}
                        className={s.teamName()}
                      />
                    </span>
                  </td>
                  <td className={s.cell({ column: "tore" })}>{formatNumber(row.tore)}</td>
                  <td className={s.end()}>{row.href !== undefined && <RowEnd />}</td>
                </CutRow>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
