import { textOf } from "@/core/copy";
import { COPY } from "@/core/copy/shared";

import { Callout } from "./Callout";
import { headGround } from "./cardStyles";
import { Chip } from "./Chip";
import { classicTitle } from "./ClassicPage";
import { CutText } from "./CutText";
import { DialogTitle, RouteDialog, RouteDialogBody } from "./Dialog";
import { Facts } from "./Facts";
import { Link } from "./Link";
import { Picture } from "./Picture";
import { figures, GoalSeparator, look, sideMarks, toreOf } from "./SpielRow";
import { StatusCardBody } from "./StatusCard";
import { TeamPlaque } from "./TeamPlaque";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { Route } from "next";
import type { ReactElement } from "react";
import type { ChipProps } from "./Chip";
import type { Fact } from "./Facts";
import type { Figures, SpielRowProps, SpielSide } from "./SpielRow";
import type { StatusCardProps, WayOn } from "./StatusCard";

/**
 * A side as the head names it: the club's name a link to its page once the club is known, and under it a
 * muted line saying where the club stands, such as its place in its group, a link to that place.
 */
type SpielHeadSide = SpielSide & {
  href?: Route;
  /**
   * Its words, such as „3. Platz · Gruppe A“ or a knockout round's name, and its target, a fragment the block holding the
   * place marks itself, since a client navigation never sets the browser's `:target`.
   */
  standing?: { text: Copy; href: Route };
};

export type SpielHeadProps = {
  /** The line above the pairing, as a competition's round stands over a scoreboard: the matchday. */
  eyebrow: Copy;
  team1: SpielHeadSide;
  team2: SpielHeadSide;
  /** Absent until a result is entered, so an unplayed match never reads 0:0. */
  result?: SpielRowProps["result"];
  /** The side that did not turn up, its name struck as a list's row strikes it, the box under the head naming the event. */
  absent?: SpielRowProps["absent"];
  /** „Vorläufig“ where the date is not agreed yet, under the score's place, since it speaks of the day and the time alike. */
  chip?: ChipProps;
};

const head = tv({
  extend: sideMarks,
  slots: {
    root: `@container grid justify-items-center gap-4 ${headGround()} p-6`,
    eyebrow: "text-xs font-medium text-fg-muted",
    side: "grid min-w-0 justify-items-center gap-2 text-center",
    // Cut with „…“ where the side's third of the head is too narrow, as a phone's is for a long name.
    name: "max-w-full min-w-0 truncate text-sm",
    standing: "min-w-0 text-xs text-balance wrap-anywhere",
  },
  variants: {
    placement: {
      // Edge to edge across the dialog's top, its top corners the box's, since a box whose overflow is not visible clips
      // its content to its rounded padding edge.
      dialog: { root: "-mx-(--dialog-padding) -mt-(--dialog-padding)" },
      // A match's own page: the same surface as a box of the column, with the card corners and the hairline.
      page: { root: "rounded-lg border border-border" },
    },
  },
});

function Tore({ score, part }: { score: Figures; part: "team1" | "team2" }) {
  return <span className={head(look(score, part)).tore()}>{toreOf(score, part)}</span>;
}

/**
 * A struck name that is a link takes the strike on the link itself, in its own colour and kept under its hover's
 * underline.
 */
function Side({ side, score, part, struck }: { side: SpielHeadSide; score: Figures; part: "team1" | "team2"; struck: boolean }) {
  const style = head({ ...look(score, part), struck: struck && side.href === undefined });
  return (
    <span className={style.side()}>
      {/* As tall as the logo, so a club's name and an open side's stand on one line. */}
      <span className="flex h-10 items-center">
        {side.logo === undefined ? (
          <TeamPlaque plaque={side.plaque} />
        ) : (
          <Picture
            kind="team"
            size={40}
            id={side.logo}
          />
        )}
      </span>
      {/* The chip after the name on its line, the name alone cut where the line is too narrow for both. */}
      <span className="flex max-w-full min-w-0 items-center gap-2">
        <CutText
          text={textOf(side.name)}
          className={style.name()}>
          {side.href === undefined ? (
            textOf(side.name)
          ) : (
            <Link
              href={side.href}
              placement={struck ? "struck" : "standalone"}
              label={side.name}
            />
          )}
        </CutText>
        {side.chip !== undefined && <Chip {...side.chip} />}
      </span>
      {side.standing !== undefined && (
        <span className={style.standing()}>
          <Link
            href={side.standing.href}
            placement="detail"
            label={side.standing.text}
          />
        </span>
      )}
    </span>
  );
}

/** The match head over the pop-up's facts and over a match page's, the one block naming a match by its two sides. */
export function SpielHead({
  eyebrow,
  team1,
  team2,
  result,
  absent,
  chip,
  placement = "dialog",
}: SpielHeadProps & { placement?: "dialog" | "page" }) {
  const score = figures(result);
  const elfmeterschiessen = result?.elfmeterschiessen === undefined ? null : COPY.shared.afterElfmeterschiessenFrom(result.tore);
  const style = head({ placement });
  return (
    <div className={style.root()}>
      <span className={style.eyebrow()}>{eyebrow}</span>
      {/* The sides stand over and under the score where enlarged text leaves them no room beside it. */}
      <div className="grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-3 @max-[11rem]:grid-cols-1">
        <Side
          side={team1}
          score={score}
          part="team1"
          struck={absent === "team1"}
        />
        <span className="grid justify-items-center gap-1.5 pt-0.5">
          <span className="text-3xl leading-none">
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
          {/* Placed under the score, and read straight after it; the line keeps its height so the sides stand still. */}
          <span className="min-h-4 text-xs text-fg-muted">{elfmeterschiessen ?? (chip && <Chip {...chip} />)}</span>
        </span>
        <Side
          side={team2}
          score={score}
          part="team2"
          struck={absent === "team2"}
        />
      </div>
    </div>
  );
}

export type SpielPopupContent = {
  /** The dialog's name, read rather than drawn: the head names the match by its two sides. */
  title: Copy;
  /** The way to the match's own page, the kit's `Link` drawn as the primary button, or as the secondary under the one to its tickets. */
  act: ReactElement;
  head: SpielHeadProps;
  facts: ReadonlyArray<Fact>;
  sonderereignis: { title: Copy; text?: Copy } | null;
};

/** The match pop-up, opening with its match read, the page it was pressed on standing until then. */
export function SpielPopup({ title, act, head: paarung, facts, sonderereignis }: SpielPopupContent) {
  return (
    <RouteDialog>
      <RouteDialogBody
        title={title}
        act={act}>
        <SpielHead {...paarung} />
        {sonderereignis !== null && (
          <Callout
            tone="danger"
            title={sonderereignis.title}
            text={sonderereignis.text}
          />
        )}
        <Facts
          look="free"
          facts={facts}
        />
      </RouteDialogBody>
    </RouteDialog>
  );
}

/**
 * The match pop-up whose match is not there, as a match deleted after its Spielplan was read: the status card in the
 * dialog, its title naming the dialog in a status card's title look, so a missing match opens where a found one does.
 */
export function SpielPopupEnd({ tone, title, next }: Pick<StatusCardProps, "tone" | "title"> & { next: WayOn }) {
  return (
    <RouteDialog>
      <StatusCardBody
        place="dialog"
        tone={tone}
        next={next}
        title={
          <DialogTitle
            text={title}
            className={classicTitle()}
          />
        }
      />
    </RouteDialog>
  );
}
