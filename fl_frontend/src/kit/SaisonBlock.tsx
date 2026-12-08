import { now } from "@/core/clock";
import { COPY } from "@/core/copy/shared";
import { SERVER_COPY } from "@/core/serverCopy";

import { Card } from "./Card";
import { Chip } from "./Chip";
import { Countdown } from "./Countdown";
import { Link } from "./Link";
import { Podium } from "./Podium";
import { SAISON_CHIP } from "./saisonChip";
import { SpielGroup } from "./SpielGroup";
import { TeamPlaque } from "./TeamPlaque";
import { tv } from "./tv";

import type { Copy, RecordText } from "@/core/copy";
import type { CalendarDay } from "@/core/format";
import type { Route } from "next";
import type { ChipProps } from "./Chip";
import type { Platz } from "./Podium";
import type { SpielRowProps } from "./SpielRow";

type Shown = SpielRowProps & { id: string };

/** One side of the opening match: its club's Kürzel, or `null` while its slot is empty. */
type OpeningSide = RecordText | null;

/**
 * The season's first match as the countdown names it: its day and time as its row shows them, its matchday's
 * label and its two sides' plaques, a side whose slot is empty in the dashed open one holding the dash.
 */
type Opening = {
  when: Copy;
  spieltag: Copy;
  team1: OpeningSide;
  team2: OpeningSide;
  /** What befell the match, drawn after its plaques as every match block draws it. */
  sonderereignis?: ChipProps;
};

/**
 * An opening side's plaque; a screen reader hears the Spielplan's words for an empty slot in place of the dashed
 * plaque's bare dash.
 */
function OpeningPlaque({ side }: { side: OpeningSide }) {
  return side === null ? (
    <>
      {/* A flex box of its own is exactly as tall as the plaque, as the line's other plaques are; a line box around
          it would add the text's strut. */}
      <span
        aria-hidden
        className="flex">
        <TeamPlaque plaque={{ quelle: COPY.shared.noValue }} />
      </span>
      <span className="sr-only">{COPY.spielplan.quelle.open}</span>
    </>
  ) : (
    <TeamPlaque plaque={side} />
  );
}

/** Where the season stands; a running season's last results and next matches each list the nearest first. */
type SaisonState =
  | {
      kind: "countdown";
      /** The season's start, as an instant. */
      start: string;
      opening?: Opening;
    }
  | { kind: "window"; until: CalendarDay; apply: Route }
  /** The application window taking no application today, in one sentence. */
  | { kind: "closed"; sentence: Copy }
  | { kind: "running"; last: readonly Shown[]; next: readonly Shown[] }
  | { kind: "decided"; plaetze: readonly [Platz, Platz, Platz, Platz] };

/**
 * The chip naming the state in the card's head, from the season's one entry, so the card and the administration draw
 * one chip for one state: a season still ahead, its application window included, as planned.
 */
const STATE_CHIP: Record<SaisonState["kind"], ChipProps> = {
  countdown: SAISON_CHIP.planned,
  window: SAISON_CHIP.planned,
  closed: SAISON_CHIP.planned,
  running: SAISON_CHIP.running,
  decided: SAISON_CHIP.decided,
};

const block = tv({
  slots: {
    // A state worded rather than listed, inside the card's padding.
    padded: "grid gap-4 p-4",
    line: "text-sm text-fg-muted",
    // The plaques alone, one short line a phone never wraps.
    opening: "flex items-center gap-2 text-sm",
    openingLabel: "text-fg-muted",
  },
});

/**
 * The state's content without its card; `stage` where the card around it is titled by the stage, such as „Bewerbung“ or
 * „1. Spieltag“, which no line inside then names again.
 */
export function SaisonBody({ state, stage = false }: { state: SaisonState; stage?: boolean }) {
  const slots = block();
  switch (state.kind) {
    case "countdown":
      return (
        <div className={slots.padded()}>
          {/* The server's instant seeds the count, so the markup it sends is the markup the page hydrates. */}
          <Countdown
            start={state.start}
            seed={now().getTime()}
          />
          {state.opening !== undefined && (
            <>
              <p className={slots.line()}>{SERVER_COPY.landing.saison.opening(state.opening.when)}</p>
              <p className={slots.opening()}>
                {!stage && <span className={slots.openingLabel()}>{state.opening.spieltag}</span>}
                <OpeningPlaque side={state.opening.team1} />
                <span aria-hidden>{COPY.shared.versus}</span>
                <OpeningPlaque side={state.opening.team2} />
                {state.opening.sonderereignis !== undefined && <Chip {...state.opening.sonderereignis} />}
              </p>
            </>
          )}
        </div>
      );
    case "window":
      return (
        <div className={slots.padded()}>
          <p>{stage ? COPY.shared.until(state.until) : SERVER_COPY.landing.saison.windowUntil(state.until)}</p>
          <Link
            href={state.apply}
            placement="button"
            look="primary"
            label={SERVER_COPY.landing.toBewerbung}
          />
        </div>
      );
    case "closed":
      return (
        <div className={slots.padded()}>
          <p>{state.sentence}</p>
        </div>
      );
    case "running":
      return (
        <>
          {state.last.length > 0 && (
            <SpielGroup
              head={SERVER_COPY.landing.saison.last}
              spiele={state.last}
            />
          )}
          {state.next.length > 0 && (
            <SpielGroup
              head={SERVER_COPY.landing.saison.next}
              spiele={state.next}
            />
          )}
        </>
      );
    case "decided":
      return <Podium plaetze={state.plaetze} />;
  }
}

/**
 * The season's card beside the hero, rendered on a request or in a cached scope, since the countdown reads the
 * server's clock for its first figures.
 */
export function SaisonBlock({ title, state }: { title: Copy; state: SaisonState }) {
  return (
    <Card
      title={title}
      chip={STATE_CHIP[state.kind]}
      // From `lg` the hero stretches the card; the podium grows its steps into the spare height, where every other
      // state's content packs at the top.
      fill={state.kind === "decided"}>
      <SaisonBody state={state} />
    </Card>
  );
}
