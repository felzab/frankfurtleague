"use client";

import { useContext, useId, useState } from "react";

import { Button } from "./Button";
import { smallCaps, stacked } from "./cardStyles";
import { EmptyState } from "./EmptyState";
import { fieldLabel, fieldRoot, messageLine, toggleBox, toggleField, toggleRow } from "./fieldStyles";
import { FormClosed } from "./formClosed";
import { useFieldFaults } from "./HeldForm";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { ReactNode } from "react";
import type { EditorRow } from "./useEditor";

type RowControl<Row extends EditorRow> = {
  row: Row;
  /** The box's name, the list's, the row's index and the field, `scorers.2.minute`, by which a kit field takes its refusal. */
  name: string;
  /** The cell's label, which stands over its control in every row. */
  label: Copy;
  /** Sets fields of this row, several where one choice empties another, as a goal's side empties its player. */
  change: (patch: Partial<Row>) => void;
};

/**
 * One cell of every row, its control a kit field showing its label and no description, so the line under a field is
 * its refusal's alone; `beside` is a toggle, which names itself, and `below` may hide a label its answers say.
 */
type RowCell<Row extends EditorRow> = {
  field: keyof Row & string;
  label: Copy;
  control: (cell: RowControl<Row>) => ReactNode;
};

/**
 * A row's cells by their place: a narrow list's first line holds `lead` and `figure`, its second `main` and `beside`,
 * which stand on one line from 42 rem, and `below` keeps a line of its own at every width.
 */
export type RowCells<Row extends EditorRow> = { lead: RowCell<Row>; figure: RowCell<Row>; main: RowCell<Row> } & (
  | { beside?: RowCell<Row>; below?: never; room?: never }
  | {
      below: RowCell<Row>;
      beside?: never;
      /**
       * The words of the box another list of the page holds beside its main field, as the goals' „Eigentor“ stands
       * beside their player: each row keeps that box's room empty, so the main fields of both lists end at one x.
       */
      room?: string;
    }
);

const recordRows = tv({
  slots: {
    // The container, not the screen, picks the rows' form, since the rail resizes the box under one viewport.
    root: "@container grid w-full min-w-0",
    // The columns every row shares, so a field stands at one x in every row.
    grid: "grid w-full grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2 text-sm @2xl:grid-cols-[auto_auto_minmax(0,1fr)_auto_auto] @2xl:gap-x-3 pointer-coarse:text-base",
    // A row brings the box's insets itself, so the hairline over it reaches the box's edges, and its cells hang from
    // their tops, so its controls stay on one line while one of them says something.
    row: `col-span-full grid grid-cols-subgrid items-start gap-y-2 p-4 ${stacked()}`,
    // Where the first line cannot hold the lead, the figure and the cross, about 285 px of the row's width with a mouse
    // and 300 px on a touch screen's larger controls, the cross stands on the label's line, and the figure reaches into
    // the cross's column, so the cross is never drawn over the figure. The query reads the list's box, the row's width
    // with its 16-px insets: under 20 rem, a row under 288 px; on a touch screen under 24 rem, a row under 352 px.
    label: smallCaps({
      class:
        "col-span-full row-start-1 @max-xs:col-span-2 @max-xs:self-center pointer-coarse:@max-sm:col-span-2 pointer-coarse:@max-sm:self-center",
    }),
    lead: "col-start-1 row-start-2",
    figure: "col-start-2 row-start-2 @max-xs:col-span-2 pointer-coarse:@max-sm:col-span-2",
    // A narrow list's second line, the main field and what stands beside it; from 42 rem its two cells are the row's own.
    second: "col-span-full row-start-3 grid items-start gap-x-2 @2xl:contents",
    main: "@2xl:col-start-3 @2xl:row-start-2",
    beside: "@2xl:col-start-4 @2xl:row-start-2",
    // A line of its own at every width, under the row's first line from 42 rem, so the main field keeps the room a name
    // needs beside the lead and the figure, which a card's three colours would leave it too little of.
    below: "col-span-full row-start-4 @2xl:col-span-4 @2xl:col-start-1 @2xl:row-start-3",
    // The cross ends with the fields' edge: its button, as wide as a control is tall, reaches past the edge by the
    // room it keeps around its 16-px glyph, 8 px with a mouse and 12 px on a touch screen.
    remove:
      "col-start-3 row-start-2 -me-2 justify-self-end @max-xs:row-start-1 @2xl:col-start-5 pointer-coarse:-me-3 pointer-coarse:@max-sm:row-start-1",
    // The label's room over the cross, which the label's own line makes needless.
    removeRoom: "@max-xs:hidden pointer-coarse:@max-sm:hidden",
    foot: `grid justify-items-start gap-1.5 p-4 ${stacked()}`,
    line: messageLine({ tone: "danger" }),
  },
  variants: {
    // The main field shares its line with what stands beside it, or takes the line whole.
    beside: {
      true: { second: "grid-cols-[minmax(0,1fr)_auto]" },
      false: { second: "grid-cols-[minmax(0,1fr)]" },
    },
  },
});

type Slots = ReturnType<typeof recordRows>;

/** A label's room, unseen, over a control no label stands over, so it stands level with the labelled controls beside it. */
function UnderLabelRoom({ room = "", children }: { room?: string; children: ReactNode }) {
  return (
    <div className={fieldRoot()}>
      <span className={fieldLabel({ class: `invisible ${room}` })}>&nbsp;</span>
      {children}
    </div>
  );
}

/** The keys of the rows as they stand, and the next key to give. */
type Keys = { keys: readonly number[]; next: number };

function RecordRow<Row extends EditorRow>({
  slots,
  cells,
  row,
  box,
  label,
  change,
  removal,
}: {
  slots: Slots;
  cells: RowCells<Row>;
  row: Row;
  /** The row's own path, `scorers.2`. */
  box: string;
  /** The label counting the row, such as „Tor 3“. */
  label: Copy;
  change: (patch: Partial<Row>) => void;
  /** The remove control's name and its act; absent in a form closed read-only. */
  removal: { label: Copy; act: () => void } | undefined;
}) {
  const labelId = useId();
  const control = (cell: RowCell<Row>) => cell.control({ row, name: `${box}.${cell.field}`, label: cell.label, change });
  return (
    <div
      role="group"
      aria-labelledby={labelId}
      className={slots.row()}>
      <div
        id={labelId}
        className={slots.label()}>
        {label}
      </div>
      <div className={slots.lead()}>{control(cells.lead)}</div>
      <div className={slots.figure()}>{control(cells.figure)}</div>
      <div className={slots.second()}>
        <div className={slots.main()}>{control(cells.main)}</div>
        {cells.beside !== undefined && (
          <div className={slots.beside()}>
            <UnderLabelRoom>{control(cells.beside)}</UnderLabelRoom>
          </div>
        )}
        {cells.room !== undefined && (
          // The other list's box, drawn from the box's own recipes, unseen, unread and unreached: it holds the room the
          // box takes.
          <div
            aria-hidden
            inert
            className={slots.beside({ class: "invisible" })}>
            <div className={toggleField()}>
              <span className={toggleRow({ in: "field" })}>
                <span className={toggleBox({ shape: "square" })} />
                <span>{cells.room}</span>
              </span>
            </div>
          </div>
        )}
      </div>
      {cells.below !== undefined && <div className={slots.below()}>{control(cells.below)}</div>}
      {removal !== undefined && (
        <div className={slots.remove()}>
          <UnderLabelRoom room={slots.removeRoom()}>
            <Button
              icon="close"
              label={removal.label}
              onPress={removal.act}
            />
          </UnderLabelRoom>
        </div>
      )}
    </div>
  );
}

/**
 * A list of records as rows of fields, such as a Spielbericht's goals; the list's own refusal, such as too many rows,
 * stands under the add control, the focus staying on the press.
 */
export function RecordRows<Row extends EditorRow>({
  label,
  name,
  rows,
  onChange,
  blank,
  cells,
  rowLabel,
  add,
  remove,
  locked,
}: {
  /** The list's name for a screen reader, the section's title naming it on the screen: a plural, „Tore“. */
  label: Copy;
  /** The list's box, `scorers`, which names each row's boxes: `scorers.2.minute`. */
  name: string;
  rows: ReadonlyArray<Row>;
  onChange: (rows: ReadonlyArray<Row>) => void;
  /** A new row as the add control makes it. */
  blank: Row;
  cells: RowCells<Row>;
  /** The label over a row by its number, from 1, such as „Tor 3“, which names the row. */
  rowLabel: (number: number) => Copy;
  /** The add control's label, such as „Tor eintragen“. */
  add: Copy;
  /** The remove control's name, such as „Tor entfernen“. */
  remove: Copy;
  /** Why the list takes no new row as the draft stands, such as a no-show's goals; each row keeps its remove control. */
  locked?: Copy;
}) {
  const slots = recordRows({ beside: cells.beside !== undefined || cells.room !== undefined });
  const isClosed = useContext(FormClosed);
  const lineId = useId();
  const [held, setHeld] = useState<Keys>(() => ({ keys: rows.map((_, index) => index), next: rows.length }));

  // A row keeps its key while the add and the remove control change the list. A list of another length was reset or
  // served anew: its rows keep their places' keys.
  let current = held;
  if (held.keys.length !== rows.length) {
    const more = Array.from({ length: Math.max(0, rows.length - held.keys.length) }, (_, index) => held.next + index);
    current = { keys: [...held.keys.slice(0, rows.length), ...more], next: held.next + more.length };
    setHeld(current);
  }

  const listError = useFieldFaults()?.[name];

  return (
    <div
      role="group"
      aria-label={label}
      aria-describedby={listError === undefined ? undefined : lineId}
      className={slots.root()}>
      {/* A closed form's empty list has no foot, so it says that none was entered rather than leave its head over nothing. */}
      {isClosed && rows.length === 0 && (
        <EmptyState
          kind="unrecorded"
          plural={label}
        />
      )}
      {rows.length > 0 && (
        <div className={slots.grid()}>
          {rows.map((row, index) => (
            <RecordRow
              key={current.keys[index]}
              slots={slots}
              cells={cells}
              row={row}
              box={`${name}.${String(index)}`}
              label={rowLabel(index + 1)}
              change={(patch) => onChange(rows.map((other, at) => (at === index ? { ...other, ...patch } : other)))}
              removal={
                isClosed
                  ? undefined
                  : {
                      label: remove,
                      act: () => {
                        setHeld((state) => ({ ...state, keys: state.keys.filter((_, at) => at !== index) }));
                        onChange(rows.filter((_, at) => at !== index));
                      },
                    }
              }
            />
          ))}
        </div>
      )}
      {!isClosed && (
        <div className={slots.foot()}>
          <Button
            variant="secondary"
            leadingIcon="create"
            label={add}
            locked={locked}
            lockedEdge="start"
            onPress={() => {
              setHeld((state) => ({ keys: [...state.keys, state.next], next: state.next + 1 }));
              onChange([...rows, blank]);
            }}
          />
          {listError !== undefined && (
            <div
              id={lineId}
              data-kit-message
              className={slots.line()}>
              {listError}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
