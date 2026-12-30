import { Card, CardActRow } from "./Card";
import { Cards } from "./CardGrid";
import { sentenceOf } from "./EmptyState";
import { Run } from "./Link";
import { ListCard } from "./ListTable";
import { SeatRows } from "./SeatRows";
import { TeamHead } from "./TeamHead";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { Route } from "next";
import type { ComponentProps, ReactElement } from "react";
import type { CardActRowProps } from "./Card";
import type { ProseText } from "./Link";
import type { SeatRow } from "./SeatRows";

/** Open work, one card per kind in its order of reading, every card drawn every day, one with nothing waiting saying so. */
type OverviewProps = {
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

export function OverviewCards({ team, cards, roster, seats }: OverviewProps) {
  return (
    <>
      {team !== undefined && <TeamHead {...team} />}
      <Cards boxes={cards.length + (roster === undefined ? 0 : 1) + (seats === undefined ? 0 : 1)}>
        {cards.map(({ id, ...card }) => (
          <ListCard
            key={id}
            {...card}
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
