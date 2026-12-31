import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { ERGEBNIS_SEPARATOR } from "@/core/format";

import { BlockBox } from "./BlockBox";
import { cardSurface, stacked } from "./cardStyles";
import { Chip } from "./Chip";
import { CutText } from "./CutText";
import { Link } from "./Link";
import { Picture } from "./Picture";
import { RowEnd } from "./RowEnd";
import { TeamPlaque } from "./TeamPlaque";
import { tv } from "./tv";

import type { Copy, Words } from "@/core/copy";
import type { Pair } from "@/core/format";
import type { Route } from "next";
import type { ReactNode } from "react";
import type { ChipProps } from "./Chip";
import type { Plaque } from "./TeamPlaque";

/** One side of a match: the club's name and its plaque, or the source of a side not yet known. */
export type SpielSide = {
  name: Words;
  plaque: Plaque;
  /** The club's logo, `null` drawing the default; absent on a side not yet known, which draws none. */
  logo?: string | null;
  /** How the club left the season, on a match from that day on, after its name. */
  chip?: ChipProps;
};

export type SpielRowProps = {
  /** The match's own page, opening as the pop-up over the list; absent where the match has no page to open yet. */
  href?: Route;
  /** When it is played, as the catalogue words it. */
  when: Copy;
  team1: SpielSide;
  team2: SpielSide;
  /** Absent until a result is entered, so an unplayed match never reads 0:0. */
  result?: { tore: Pair; elfmeterschiessen?: Pair };
  /** The row's one chip, such as „Vorläufig“ on a match whose date is not confirmed. */
  chip?: ChipProps;
  /** Something befell the match: its sides' names and plaques muted, the logos and the chip in their own colours. */
  muted?: boolean;
  /** The side that did not turn up, its name struck, which is how a row says which; the chip does not repeat it. */
  absent?: "team1" | "team2";
  /** `false` in a list of many, whose cards in view would each cost a request. */
  prefetch?: false;
};

/**
 * The one-line row's columns: the when column at least a date's width and as wide as the list's widest date, a row's
 * chip standing under its date so that it widens no other row, the sides taking what is left; a list under 38 rem, whose
 * cards span the columns, holds it to a quarter, so under enlarged text the gaps have room and no card outgrows its box.
 */
export const spielTracks = tv({
  base: "[--spiel-columns:minmax(min(9.5rem,25%),max-content)_minmax(0,1fr)_minmax(0,3rem)_minmax(0,1fr)_auto]",
});

/**
 * The holder of a list's match columns, every row taking them as a subgrid, so the score and the sides stand at one x
 * down the whole list.
 */
export const spielColumns = tv({ base: `${spielTracks()} grid grid-cols-(--spiel-columns) gap-x-3` });

/**
 * Boxes of matches two a row from 42 rem, each its own container, so its width alone picks its row's form, which is
 * the two-line card for every box, since none is 42 rem wide.
 */
const spielPairs = tv({
  slots: {
    // A container too, so a card two a row keeps its chip beside its date and its names level with its neighbour's.
    list: "@container/pairs grid gap-3 @2xl:grid-cols-2",
    box: cardSurface({ class: `@container overflow-hidden ${spielColumns()}` }),
  },
});

/** The boxes, and under them a muted line saying what the list's matches leave unsaid, such as the matchday's byes. */
function SpielPairList({ children, note }: { children: ReactNode; note?: Copy | undefined }) {
  return (
    <BlockBox>
      <div className={spielPairs().list()}>{children}</div>
      {note !== undefined && <p className="mt-3 text-sm text-fg-muted">{note}</p>}
    </BlockBox>
  );
}

/** A part standing between the box holding the columns and a row, which hands the columns on to the row. */
export const spielSubgrid = tv({ base: "col-span-full grid grid-cols-subgrid" });

/**
 * The one-line row and the card's lines, its date line a chip's height, chip or none, so every card stands as tall as
 * every other save a narrow one whose chip stands under its date; it spans the columns, which it does not use.
 */
const forms = tv({
  slots: {
    // A set height, since Chromium leaves a subgrid's rows at the top of a least height, uncentred.
    line: `${spielSubgrid()} h-14 grid-rows-[1.5rem_1rem] content-center items-center gap-x-3 px-4 text-sm @max-2xl:hidden`,
    card: "col-span-full grid grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_1.5rem_1.5rem] items-center gap-x-3 gap-y-1 px-4 py-3 text-base @max-[14rem]:grid-rows-none @max-[14rem]:gap-y-3 @2xl:hidden",
  },
});

/** How a side's name and goals are marked wherever a match's two sides stand, each block extending it with its layout. */
export const sideMarks = tv({
  slots: {
    name: "",
    tore: "font-numeric",
  },
  variants: {
    winner: {
      true: { name: "font-semibold" },
    },
    tore: {
      counted: { tore: "font-bold" },
      lost: { tore: "font-normal" },
      none: { tore: "font-normal text-fg-muted" },
    },
    muted: {
      true: { name: "text-fg-muted" },
    },
    struck: {
      true: { name: "line-through" },
    },
  },
});

const row = tv({
  extend: sideMarks,
  slots: {
    // Only enlarged text makes a list this narrow, where the name and the chip go under the plaque rather than the name
    // out of sight and the chip over the goals, the gap under it smaller than the one between the two sides.
    side: "flex min-w-0 items-center gap-x-2 gap-y-0.5 @max-[14rem]:flex-wrap",
    name: "min-w-0 truncate",
  },
  variants: {
    // The first side on desktop: the name, its plaque, then the logo, so the logo stands nearest the score.
    mirrored: {
      true: { side: "justify-end" },
    },
  },
});

/** Each side's figure, or `null` before a result. */
export type Figures = { team1: number; team2: number; elfmeterschiessen: boolean } | null;

/** Each side's figure: its goals, a shoot-out's goals added, as the league reports it. */
export function figures(result: SpielRowProps["result"]): Figures {
  if (result === undefined) return null;
  const { tore, elfmeterschiessen } = result;
  return {
    team1: tore.team1 + (elfmeterschiessen?.team1 ?? 0),
    team2: tore.team2 + (elfmeterschiessen?.team2 ?? 0),
    elfmeterschiessen: elfmeterschiessen !== undefined,
  };
}

/** How one side reads, as `sideMarks`' variants: whether it won, and how its goals count. */
export function look(score: Figures, side: "team1" | "team2") {
  if (score === null) return { winner: false, tore: "none" } as const;
  const own = score[side];
  const other = score[side === "team1" ? "team2" : "team1"];
  return { winner: own > other, tore: score.elfmeterschiessen && own < other ? "lost" : "counted" } as const;
}

/** One side's goals, or the empty mark before a result: a row's, a head's and a bracket card's figure. */
export function toreOf(score: Figures, part: "team1" | "team2") {
  return score === null ? COPY.shared.noValue : score[part];
}

/** The mark between the two sides' goals, muted with them before a result. */
export function GoalSeparator({ score }: { score: Figures }) {
  return <span className={score === null ? "text-fg-muted" : undefined}>{ERGEBNIS_SEPARATOR}</span>;
}

type SideProps = { side: SpielSide; score: Figures; part: "team1" | "team2"; mirrored?: boolean } & Pick<SpielRowProps, "muted" | "absent">;

function Side({ side, score, part, mirrored, muted, absent }: SideProps) {
  const style = row({ ...look(score, part), mirrored: mirrored === true, muted: muted === true, struck: absent === part });
  const name = textOf(side.name);
  const plaque = (
    <TeamPlaque
      plaque={side.plaque}
      muted={muted === true}
    />
  );
  const logo = side.logo !== undefined && (
    <Picture
      kind="team"
      size={24}
      id={side.logo}
    />
  );
  return (
    <span className={style.side()}>
      {mirrored !== true && (
        <>
          {logo}
          {plaque}
        </>
      )}
      <CutText
        text={name}
        className={style.name()}
      />
      {side.chip !== undefined && <Chip {...side.chip} />}
      {mirrored === true && (
        <>
          {plaque}
          {logo}
        </>
      )}
    </span>
  );
}

function Tore({ score, part }: { score: Figures; part: "team1" | "team2" }) {
  return <span className={row(look(score, part)).tore()}>{toreOf(score, part)}</span>;
}

/**
 * The one-line row's score: centred in the row's two lines, or, after a shoot-out, on the first with „n. E.“ under
 * it, the pair centred together, so the row keeps one height either way.
 */
const scoreCell = tv({
  base: "col-start-3 row-start-1 text-center text-base",
  variants: { elfmeterschiessen: { true: "", false: "row-span-2" } },
});

/**
 * When the match is played, whole in both forms: on the card, under text a visitor's browser enlarges, it takes a second
 * line rather than lose its time.
 */
const whenWords = "min-w-0 font-numeric text-fg-muted";

/** A match in a list, the whole row a link to it, every row the same height with or without a shoot-out or a chip. */
function SpielRow({ href, when, team1, team2, result, chip, muted, absent, prefetch }: SpielRowProps) {
  const score = figures(result);
  const elfmeterschiessen = score?.elfmeterschiessen === true ? COPY.shared.afterElfmeterschiessen : null;
  const form = forms();
  const sonderereignisMarks = { muted, absent };

  const body = (
    <>
      <span className={form.line()}>
        {/* The chip under the date, the pair centred together, as „n. E.“ stands under the score. */}
        <span className="col-start-1 row-span-2 row-start-1 flex flex-col items-start justify-center gap-0.5 whitespace-nowrap">
          <span className={whenWords}>{when}</span>
          {chip !== undefined && <Chip {...chip} />}
        </span>
        <span className="col-start-2 row-span-2 row-start-1">
          <Side
            side={team1}
            score={score}
            part="team1"
            mirrored
            {...sonderereignisMarks}
          />
        </span>
        <span className={scoreCell({ elfmeterschiessen: elfmeterschiessen !== null })}>
          <Tore
            score={score}
            part="team1"
          />
          <GoalSeparator score={score} />
          <Tore
            score={score}
            part="team2"
          />
        </span>
        {/* Placed under the score, and read straight after it. */}
        {elfmeterschiessen !== null && <span className="col-start-3 row-start-2 text-center text-xs text-fg-muted">{elfmeterschiessen}</span>}
        <span className="col-start-4 row-span-2 row-start-1 flex min-w-0 items-center gap-2">
          <Side
            side={team2}
            score={score}
            part="team2"
            {...sonderereignisMarks}
          />
        </span>
        {/* A row in a list says it leads on; the phone's form stands as a card of its own and says nothing. */}
        {href !== undefined && (
          <span className="col-start-5 row-span-2 row-start-1 flex self-stretch">
            <RowEnd />
          </span>
        )}
      </span>
      <span className={form.card()}>
        {/* Over both columns, so a wide chip takes no room from the names, the chip under the date in a box under 28 rem,
            where the longest date and chip share no line. */}
        <span className="col-span-full grid min-h-5 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 text-xs text-fg-muted">
          <span className={whenWords}>{when}</span>
          {/* „n. E.“ last, so it stays over the goals it qualifies; on the date's line once the chip stands under it. */}
          <span className="flex items-center gap-2 @max-md:contents @2xl/pairs:flex">
            {chip !== undefined && (
              <span className="flex @max-md:row-start-2">
                <Chip {...chip} />
              </span>
            )}
            {elfmeterschiessen !== null && <span className="@max-md:col-start-2 @max-md:row-start-1">{elfmeterschiessen}</span>}
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <Side
            side={team1}
            score={score}
            part="team1"
            {...sonderereignisMarks}
          />
        </span>
        <span className="min-w-7 text-end">
          <Tore
            score={score}
            part="team1"
          />
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <Side
            side={team2}
            score={score}
            part="team2"
            {...sonderereignisMarks}
          />
        </span>
        <span className="min-w-7 text-end">
          <Tore
            score={score}
            part="team2"
          />
        </span>
      </span>
    </>
  );

  return (
    <div className={spielSubgrid({ class: stacked() })}>
      {href === undefined ? (
        // The same row in a box that leads nowhere: no hover, no focus, no chevron.
        <div className={spielSubgrid({ class: "text-fg" })}>{body}</div>
      ) : (
        <Link
          href={href}
          placement="card"
          subgrid
          prefetch={prefetch}>
          {body}
        </Link>
      )}
    </div>
  );
}

/**
 * The box of a list's rows; a part handing columns on is never a container, since a grid that establishes an
 * independent formatting context is no subgrid and drops the columns.
 */
function rowsBox(bare: boolean, columns: "own" | "outer") {
  const grid = columns === "own" ? `@container ${spielColumns()}` : spielSubgrid();
  return bare ? grid : cardSurface({ class: `overflow-hidden ${grid}` });
}

/**
 * Matches one under another in one box, whose own width rather than the screen's picks the rows' form: the one-line row
 * from 42 rem and the two-line card below it.
 */
export function SpielList({
  spiele,
  layout = "rows",
  bare = false,
  columns = "own",
  note,
}: { spiele: ReadonlyArray<SpielRowProps & { id: string }> } & (
  | { layout?: "rows"; bare?: boolean; columns?: "own" | "outer"; note?: never }
  | { layout: "cards"; bare?: never; columns?: never; note?: Copy | undefined }
)) {
  if (layout === "cards") {
    return (
      <SpielPairList note={note}>
        {spiele.map(({ id, ...spiel }) => (
          <div
            key={id}
            className={spielPairs().box()}>
            <SpielRow {...spiel} />
          </div>
        ))}
      </SpielPairList>
    );
  }
  return (
    <div className={rowsBox(bare, columns)}>
      {spiele.map(({ id, ...spiel }) => (
        <SpielRow
          key={id}
          {...spiel}
        />
      ))}
    </div>
  );
}
