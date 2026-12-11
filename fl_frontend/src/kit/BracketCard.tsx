import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";
import { formatNumber } from "@/core/format";

import { cardSurface } from "./cardStyles";
import { Chip } from "./Chip";
import { CutText } from "./CutText";
import { Link } from "./Link";
import { figures, look, sideMarks, toreOf } from "./SpielRow";
import { TeamPlaque } from "./TeamPlaque";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { Route } from "next";
import type { Figures, SpielRowProps, SpielSide } from "./SpielRow";

/*
 * The card takes its form from the box of the tree it stands in, never from its own, since its own width is the
 * form's result: a tree narrower than 42 rem draws the narrow card, of plaques alone, and so does a tree eight matches
 * wide under 64 rem, whose column is an eighth of the box.
 */
const card = tv({
  extend: sideMarks,
  slots: {
    // Narrower between the plaque and the figure on the narrow card, so a two-digit figure fits inside its padding.
    line: "flex min-h-6 min-w-0 items-center justify-between gap-1.5",
    side: "flex min-w-0 items-center gap-2",
    // The narrow card draws the plaque alone, the name still the link's words for a screen reader.
    name: "min-w-0 truncate",
    // What befell the club, which the narrow card has no room to draw and a screen reader still hears there.
    chip: "",
    tore: "whitespace-nowrap",
    // One column the card's width and no wider, so a long name, or a date beside a chip, is cut rather than pushing the
    // figures out of the card.
    body: "grid grid-cols-[minmax(0,1fr)] gap-1 p-2",
    // On every card, the narrow one's too: the match's number, by which a later round's plaque names it, and „n. E.“
    // last, over the figures it qualifies, as on a match row's card.
    head: "flex h-4 items-center justify-between gap-1.5 font-numeric text-xs text-fg-muted",
    number: "",
    figure: "",
    // The narrow card has no room for the line, which a screen reader still hears there: the date and what befell the
    // match.
    when: "mt-1 border-t border-border pt-2 font-numeric text-xs text-fg-muted",
    // A chip's height whether a chip stands on it or not, so every card of the tree stays one size.
    whenLine: "flex h-5 items-center justify-between gap-2",
    date: "min-w-0 truncate",
  },
  variants: {
    // Where the narrow card ends: at a 42-rem box, or at 64 rem in an eight-wide tree. „Spiel 62“ would not fit beside
    // „n. E.“ on the narrow card, which shows the figure alone, „Spiel 62“ still what a screen reader hears.
    eighth: {
      false: {
        line: "@2xl:gap-2",
        name: "@max-2xl:sr-only",
        chip: "@max-2xl:sr-only",
        body: "@2xl:px-3 @2xl:py-3",
        number: "@max-2xl:sr-only",
        figure: "@2xl:hidden",
        when: "@max-2xl:sr-only",
      },
      true: {
        line: "@5xl:gap-2",
        name: "@max-5xl:sr-only",
        chip: "@max-5xl:sr-only",
        body: "@5xl:px-3 @5xl:py-3",
        number: "@max-5xl:sr-only",
        figure: "@5xl:hidden",
        when: "@max-5xl:sr-only",
      },
    },
  },
  defaultVariants: { eighth: false },
});

type LineProps = { side: SpielSide; score: Figures; part: "team1" | "team2"; eighth: boolean } & Pick<SpielRowProps, "muted" | "absent">;

function Line({ side, score, part, eighth, muted = false, absent }: LineProps) {
  const marks = look(score, part);
  const struck = absent === part;
  // A card sets both figures bold whatever the outcome, a shoot-out loser's included, where a match row sets
  // that loser's goals regular: with the shoot-out's goals added, the higher figure is the winner's.
  const style = card({ ...marks, tore: marks.tore === "lost" ? "counted" : marks.tore, muted, struck, eighth });
  const name = textOf(side.name);
  return (
    <span className={style.line()}>
      <span className={style.side()}>
        <TeamPlaque
          plaque={side.plaque}
          muted={muted}
          struck={struck}
          eighth={eighth}
        />
        <CutText
          text={name}
          className={style.name()}
        />
        {side.chip !== undefined && (
          <span className={style.chip()}>
            <Chip {...side.chip} />
          </span>
        )}
      </span>
      <span className={style.tore()}>{toreOf(score, part)}</span>
    </span>
  );
}

/**
 * A knockout match in the bracket, every card one size, the narrow card's plaques carrying the muting and the strike
 * of a match something befell, since it has no room for the chip.
 */
export function BracketCard({
  href,
  spielNr,
  when,
  team1,
  team2,
  result,
  chip,
  muted,
  absent,
  anchor,
  eighth = false,
}: {
  /** The card's fragment, so a link elsewhere, such as a club's line in a match head, opens the tree at it. */
  anchor?: string;
  /** The card stands in a tree eight matches wide, its column an eighth of the box. */
  eighth?: boolean;
  href?: Route;
  spielNr: number;
  when: Copy;
  team1: SpielSide;
  team2: SpielSide;
} & Pick<SpielRowProps, "result" | "chip" | "muted" | "absent">) {
  const score = figures(result);
  const elfmeterschiessen = score?.elfmeterschiessen === true ? COPY.shared.afterElfmeterschiessen : null;
  const style = card({ eighth });
  const sonderereignisMarks = { muted, absent };
  const body = (
    <span className={style.body()}>
      <span className={style.head()}>
        <span className={style.number()}>{COPY.spielplan.number(spielNr)}</span>
        <span
          aria-hidden
          className={style.figure()}>
          {formatNumber(spielNr)}
        </span>
        {elfmeterschiessen}
      </span>
      <Line
        side={team1}
        score={score}
        part="team1"
        eighth={eighth}
        {...sonderereignisMarks}
      />
      <Line
        side={team2}
        score={score}
        part="team2"
        eighth={eighth}
        {...sonderereignisMarks}
      />
      <span className={style.when()}>
        <span className={style.whenLine()}>
          <span className={style.date()}>{when}</span>
          {chip !== undefined && <Chip {...chip} />}
        </span>
      </span>
    </span>
  );
  return (
    <div
      id={anchor}
      className={cardSurface({ class: "kit-target overflow-hidden text-sm" })}>
      {href === undefined ? (
        body
      ) : (
        <Link
          href={href}
          placement="card">
          {body}
        </Link>
      )}
    </div>
  );
}
