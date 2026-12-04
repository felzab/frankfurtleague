"use client";

import { useId, useState } from "react";

import { textOf } from "@/core/copy";
import { formatNumber } from "@/core/format";

import { Button } from "./Button";
import { card, nameWithChips, rowHeight, stacked, tableBase } from "./cardStyles";
import { Tick } from "./Checkbox";
import { Chip } from "./Chip";
import { CutText } from "./CutText";
import { EmptyState } from "./EmptyState";
import { useFieldFaults } from "./HeldForm";
import { RolleMark } from "./RolleMark";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { ChipProps } from "./Chip";
import type { EmptyStateProps } from "./EmptyState";
import type { RolleMarkProps } from "./RolleMark";

/** One table row a pupil at every width, its tick and act in the row, where the kit's `Table` stacks a phone row's acts. */
const lineup = tv({
  extend: tableBase,
  slots: {
    card: card().root(),
    // A block among an editor's boxes, so its head stands in the 16 px every box of the editor pads its head with.
    band: card().head({ class: "py-4" }),
    title: card().title(),
    count: card().count(),
    // `w-full` lets the name's column take the room the others leave.
    box: card().body({ class: "@container w-full overflow-x-auto" }),
    row: `relative ${rowHeight({ form: "fixed" })} ${stacked()}`,
    // Keeps a name over its line, 36 px, or over its chip on a phone, 42, inside the row's 52 with a mouse or 56 by touch.
    name: "py-1 pointer-coarse:@max-2xl:py-1.5",
    // The facts beside the name narrow its column to 5 rem and no less; no status column stands, since a row of several
    // lines cannot centre one against its taller tick and act.
    nameLine: "min-w-20",
    // Wraps rather than being cut, since a touch reaches no tooltip, and breaks anywhere, so it never widens the column.
    line: "block text-xs wrap-anywhere",
    acts: "flex items-center justify-end",
  },
  variants: {
    align: {
      start: { head: "text-start", cell: "text-start" },
      // Figures and the tick stand centred under their heads, as a league table's figures do.
      centre: { head: "text-center", cell: "text-center" },
    },
    figures: { true: { cell: "font-numeric" } },
    // A shirt number's column: two figures and its padding at the least.
    count: { true: { head: "min-w-12" } },
    // Left out of a phone's box, whose row is the name, the number and the row's controls.
    desktop: { true: { head: "@max-2xl:hidden", cell: "@max-2xl:hidden" } },
    // A pupil the squad no longer holds.
    muted: { true: { row: "text-fg-muted" } },
    tone: {
      muted: { line: "text-fg-muted" },
      danger: { line: "text-danger" },
    },
  },
});

/**
 * Two of `useEditor`'s array values, each a set in one sorted order, since the editor compares arrays place by place and
 * a pupil named and taken out again must leave the draft as it was stored.
 */
export type LineupValue = { picked: ReadonlyArray<string>; starters: ReadonlyArray<string> };

const inOrder = (ids: Iterable<string>) => [...new Set(ids)].sort();

/** A line-up's value in its one order, from the ids as a read serves them or a press leaves them; a starter is named. */
export function lineupValue(picked: Iterable<string>, starters: Iterable<string>): LineupValue {
  const named = inOrder(picked);
  return { picked: named, starters: inOrder(starters).filter((id) => named.includes(id)) };
}

/** How many start: the starters `value` names and the nameless entries that started, as the write counts them. */
export const lineupStarters = (value: LineupValue, nameless: ReadonlyArray<NamelessEntry>) =>
  value.starters.length + nameless.filter((entry) => entry.starts).length;

const placeOf = (value: LineupValue, id: string) => (!value.picked.includes(id) ? "rest" : value.starters.includes(id) ? "starts" : "bench");

/**
 * How many pupils stand elsewhere in the draft than in the stored line-up, the changes an editor counts for it, where
 * its changed fields are two at the most however many pupils moved.
 */
export function lineupMoves(stored: LineupValue, draft: LineupValue): number {
  return inOrder([...stored.picked, ...draft.picked]).filter((id) => placeOf(stored, id) !== placeOf(draft, id)).length;
}

/** One pupil of the squad, or one a stored line-up still names. */
export type LineupPlayer = {
  id: string;
  name: Words;
  /** The shirt number, which orders both lists; a pupil with none stands after the numbered ones. */
  nummer: number | null;
  /** In a box from 42 rem alone: a phone's row is the name, the number and the row's controls. */
  position?: Words;
  /** The role the pupil holds in the squad, the boxed letter after the name. */
  mark?: RolleMarkProps;
  chip?: ChipProps;
  /**
   * Registered after the season began: named only while fewer regular pupils than `startersMax` are, and no more of
   * them than that gap leaves.
   */
  nominee?: boolean;
  /** The line under the name of a pupil the squad no longer holds, whose row leaves by its cross and comes back nowhere. */
  gone?: Copy;
};

/** Every word the block shows, the caller's. */
export type LineupWords = {
  /** The picked list's title and its table's name. */
  picked: Copy;
  /** The other list's: the squad's pupils the line-up does not name. */
  rest: Copy;
  name: Copy;
  nummer: Copy;
  position: Copy;
  /** The tick's column, which with the pupil's name is each tick's name. */
  starts: Copy;
  /** The word at a squad row's end. */
  pick: Copy;
  /** The cross's name, which its tooltip shows. */
  remove: Copy;
  /** In the picked list's place while it names nobody: its blank slate, as an editor's every list with nothing in it yet. */
  none: EmptyStateProps;
  /** In the other list's place where the team has no squad, alike. */
  noKader: EmptyStateProps;
  /** On the row of a tick pressed while `startersMax` pupils already start. */
  startersFull: Copy;
  /** Why a nominee cannot be named, and on a named nominee's row once the regular pupils leave no gap for them. */
  nomineeLocked: Copy;
  /** The name of an entry naming nobody: a pupil erased after the match was played, whose place stands. */
  anonymous: Words;
};

/** An entry of the stored line-up naming nobody, a pupil erased after the match was played: whether they started. */
export type NamelessEntry = { starts: boolean };

type LineupProps = {
  /** The squad, and every pupil `value` names: a named one the squad no longer holds carries `gone`. */
  players: ReadonlyArray<LineupPlayer>;
  value: LineupValue;
  /**
   * The stored entries naming nobody, which the club fielded: each stands read-only and counts as the write counts it,
   * and `value` never holds one, since every save keeps them as stored.
   */
  nameless: ReadonlyArray<NamelessEntry>;
  onChange: (value: LineupValue) => void;
  /** How many start at the most, which is also how many regular pupils leave no place for a nominee. */
  startersMax: number;
  words: LineupWords;
  /**
   * `locked` draws each act locked with no reason of its own, which the editor's lock line says once, and `out` draws
   * none; the ticks stand read-only either way, since they still say who started.
   */
  acts?: "locked" | "out";
  /** A named pupil's own box, by which the save refuses that pupil on the row's line and its tick. */
  boxOf: (id: string) => string;
};

/** A pupil with no number stands after the numbered ones, in the order given. */
const byNummer = (one: LineupPlayer, other: LineupPlayer) =>
  one.nummer === other.nummer ? 0 : one.nummer === null ? 1 : other.nummer === null ? -1 : one.nummer - other.nummer;

const NUMMER = { align: "centre", figures: true, count: true } as const;
const POSITION = { align: "start", desktop: true } as const;
const TICK = { align: "centre" } as const;

/** A row's own line under its name: something to put right, or what the row is. */
type RowLine = { tone: "danger" | "muted"; text: Copy };

function NameCell({ player, nameId, line = null, lineId }: { player: LineupPlayer; nameId?: string; line?: RowLine | null; lineId?: string }) {
  const s = lineup({ tone: line?.tone });
  const words = nameWithChips();
  return (
    <td className={s.name()}>
      <span className={words.line({ class: s.nameLine() })}>
        <span className={words.head()}>
          <CutText
            id={nameId}
            text={textOf(player.name)}
            className={words.name()}
          />
          {player.mark !== undefined && <RolleMark {...player.mark} />}
        </span>
        {player.chip !== undefined && (
          <span className={words.chips()}>
            <Chip {...player.chip} />
          </span>
        )}
      </span>
      {line !== null && (
        <span
          id={lineId}
          className={s.line()}>
          {line.text}
        </span>
      )}
    </td>
  );
}

function FactCells({ player }: { player: LineupPlayer }) {
  return (
    <>
      <td className={lineup(NUMMER).cell()}>{player.nummer !== null && formatNumber(player.nummer)}</td>
      <td className={lineup(POSITION).cell()}>{player.position !== undefined && textOf(player.position)}</td>
    </>
  );
}

function FactHeads({ words }: { words: Pick<LineupWords, "name" | "nummer" | "position"> }) {
  return (
    <>
      <th
        scope="col"
        className={lineup({ align: "start" }).head()}>
        {words.name}
      </th>
      <th
        scope="col"
        className={lineup(NUMMER).head()}>
        {words.nummer}
      </th>
      <th
        scope="col"
        className={lineup(POSITION).head()}>
        {words.position}
      </th>
    </>
  );
}

/**
 * A match's line-up over the squad's other pupils; a regular pupil named past the nominees' gap takes no nominee out,
 * the named nominees saying so on their rows, so the person chooses whom to take out.
 */
export function Lineup({ players, value, nameless, onChange, startersMax, words, acts, boxOf }: LineupProps) {
  const id = useId();
  const faults = useFieldFaults();
  // The row whose tick was pressed with the starters complete; it says so while that still holds.
  const [pressed, setPressed] = useState<string | null>(null);

  const ordered = [...players].sort(byNummer);
  const picked = ordered.filter((player) => value.picked.includes(player.id));
  const rest = ordered.filter((player) => !value.picked.includes(player.id) && player.gone === undefined);
  const hasKader = players.some((player) => player.gone === undefined);

  const isFull = lineupStarters(value, nameless) >= startersMax;
  const nominees = picked.filter((player) => player.nominee === true).length;
  // An entry naming nobody holds no squad row, so nothing says it was nominated late: the write counts it regular.
  const gap = Math.max(0, startersMax - (picked.length + nameless.length - nominees));

  const change = (named: Iterable<string>, starters: Iterable<string>) => {
    setPressed(null);
    onChange(lineupValue(named, starters));
  };
  const without = (ids: ReadonlyArray<string>, gone: string) => ids.filter((other) => other !== gone);
  const tick = (player: LineupPlayer, starts: boolean) => {
    if (starts && isFull) setPressed(player.id);
    else change(value.picked, starts ? [...value.starters, player.id] : without(value.starters, player.id));
  };

  const lineOf = (player: LineupPlayer, starts: boolean): RowLine | null => {
    const refusal = faults?.[boxOf(player.id)];
    if (refusal !== undefined) return { tone: "danger", text: refusal };
    if (pressed === player.id && isFull && !starts) return { tone: "danger", text: words.startersFull };
    if (player.nominee === true && nominees > gap) return { tone: "danger", text: words.nomineeLocked };
    return player.gone === undefined ? null : { tone: "muted", text: player.gone };
  };

  const s = lineup();
  const startsId = `${id}-starts`;
  return (
    <>
      <section className={s.card()}>
        <div className={s.band()}>
          <h2 className={s.title()}>{words.picked}</h2>
          <span className={s.count()}>{picked.length + nameless.length}</span>
        </div>
        <div className={s.box()}>
          {picked.length + nameless.length === 0 ? (
            <EmptyState {...words.none} />
          ) : (
            <table
              aria-label={words.picked}
              className={s.sheet()}>
              <thead>
                <tr className={s.headRow()}>
                  <FactHeads words={words} />
                  <th
                    id={startsId}
                    scope="col"
                    className={lineup(TICK).head()}>
                    {words.starts}
                  </th>
                  {/* The crosses' column names nothing, so its head is no header cell. */}
                  <td className={s.head()} />
                </tr>
              </thead>
              <tbody>
                {picked.map((player) => {
                  const starts = value.starters.includes(player.id);
                  const line = lineOf(player, starts);
                  const nameId = `${id}-${player.id}`;
                  const lineId = `${nameId}-line`;
                  // Dimmed as a closed act is and still pressed, so the press can be answered on the row.
                  const isOpenTick = isFull && !starts;
                  return (
                    <tr
                      key={player.id}
                      className={lineup({ muted: player.gone !== undefined }).row()}>
                      <NameCell
                        player={player}
                        nameId={nameId}
                        line={line}
                        lineId={lineId}
                      />
                      <FactCells player={player} />
                      <td className={lineup(TICK).cell()}>
                        <Tick
                          name={boxOf(player.id)}
                          aria-labelledby={`${startsId} ${nameId}`}
                          aria-describedby={line === null ? undefined : lineId}
                          isSelected={starts}
                          isDisabled={acts !== undefined || player.gone !== undefined}
                          columnFull={isOpenTick}
                          onChange={(isSelected) => tick(player, isSelected)}
                        />
                      </td>
                      <td className={s.end()}>
                        {acts !== "out" && (
                          <div className={s.acts()}>
                            <Button
                              icon="close"
                              label={words.remove}
                              locked={acts === "locked" || undefined}
                              onPress={() => change(without(value.picked, player.id), without(value.starters, player.id))}
                            />
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
                {/* After the numbered pupils, as a pupil without a number stands, in their stored order: no person
                    stands behind one, so its place names it, and no act reaches it. */}
                {nameless.map((entry, place) => {
                  const nameId = `${id}-nameless-${String(place)}`;
                  return (
                    <tr
                      key={nameId}
                      className={lineup({ muted: true }).row()}>
                      <NameCell
                        player={{ id: nameId, name: words.anonymous, nummer: null }}
                        nameId={nameId}
                      />
                      <FactCells player={{ id: nameId, name: words.anonymous, nummer: null }} />
                      <td className={lineup(TICK).cell()}>
                        <Tick
                          aria-labelledby={`${startsId} ${nameId}`}
                          isSelected={entry.starts}
                          isDisabled
                          onChange={() => undefined}
                        />
                      </td>
                      <td className={s.end()} />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>
      <section className={s.card()}>
        <div className={s.band()}>
          <h2 className={s.title()}>{words.rest}</h2>
          <span className={s.count()}>{rest.length}</span>
        </div>
        {!hasKader && (
          <div className={s.box()}>
            <EmptyState {...words.noKader} />
          </div>
        )}
        {rest.length > 0 && (
          <div className={s.box()}>
            <table
              aria-label={words.rest}
              className={s.sheet()}>
              <thead>
                <tr className={s.headRow()}>
                  <FactHeads words={words} />
                  <td className={s.head()} />
                </tr>
              </thead>
              <tbody>
                {rest.map((player) => (
                  <tr
                    key={player.id}
                    className={s.row()}>
                    <NameCell player={player} />
                    <FactCells player={player} />
                    <td className={s.end()}>
                      {acts !== "out" && (
                        <div className={s.acts()}>
                          <Button
                            variant="secondary"
                            label={words.pick}
                            // The line-up's own lock is said by the lock line; a nominee's is this row's alone.
                            locked={acts === "locked" || (player.nominee === true && nominees >= gap ? words.nomineeLocked : undefined)}
                            onPress={() => change([...value.picked, player.id], value.starters)}
                          />
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
