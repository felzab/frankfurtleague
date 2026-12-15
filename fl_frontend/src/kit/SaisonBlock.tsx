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
import type { Route } from "next";
import type { ChipProps } from "./Chip";
import type { Platz } from "./Podium";
import type { SpielRowProps } from "./SpielRow";

type Shown = SpielRowProps & { id: string };

/** One side of the opening match: its club's Kürzel, or `null` while its slot is empty. */
type OpeningSide = RecordText | null;

/**
 * The season's first match as the countdown names it under its label: its matchday's label and its two sides' plaques,
 * a side whose slot is empty in the dashed open one holding the dash.
 */
type Opening = {
  spieltag: Copy;
  /** Its day, where the label counts to the season's start rather than to its kick-off. */
  when?: Copy;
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
      /** The instant the figures count to: the opening match's kick-off where it is timed, else the season's start. */
      target: string;
      /** What the figures count to, in words naming that one instant. */
      label: Copy;
      opening?: Opening;
    }
  /** An open application window, whose dates stand once: on the stage card's head, or on the landing's band. */
  | { kind: "window"; apply: Route }
  /** A state said in one sentence, such as a closed application window. */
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
    // One short line, which a phone too narrow for it breaks between its parts rather than inside one.
    opening: "flex flex-wrap items-center gap-2 text-sm",
    openingLabel: "text-fg-muted",
    // A date as a match's row draws its own.
    openingWhen: "font-numeric text-fg-muted",
  },
  variants: {
    // A stage card's words read at its head's size.
    stage: { true: { padded: "text-sm" } },
  },
});

/**
 * The state's content without its card; `stage` where the card around it is titled by the stage, such as „Bewerbung“ or
 * „1. Spieltag“, which no line inside then names again.
 */
export function SaisonBody({ state, stage = false }: { state: SaisonState; stage?: boolean }) {
  const slots = block({ stage });
  switch (state.kind) {
    case "countdown":
      return (
        <div className={slots.padded()}>
          {/* The server's instant seeds the count, so the markup it sends is the markup the page hydrates. */}
          <Countdown
            target={state.target}
            seed={now().getTime()}
          />
          <p className={slots.line()}>{state.label}</p>
          {state.opening !== undefined && (
            <p className={slots.opening()}>
              {!stage && <span className={slots.openingLabel()}>{state.opening.spieltag}</span>}
              {state.opening.when !== undefined && <span className={slots.openingWhen()}>{state.opening.when}</span>}
              <OpeningPlaque side={state.opening.team1} />
              <span aria-hidden>{COPY.shared.versus}</span>
              <OpeningPlaque side={state.opening.team2} />
              {state.opening.sonderereignis !== undefined && <Chip {...state.opening.sonderereignis} />}
            </p>
          )}
        </div>
      );
    case "window":
      return (
        <div className={slots.padded()}>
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
      // From the start day a season has neither to list while its matches are undated, or once the first are played with
      // no result entered and none ahead dated.
      if (state.last.length === 0 && state.next.length === 0) {
        return (
          <div className={slots.padded()}>
            <p>{COPY.shared.empty.none(SERVER_COPY.overview.card.ergebnisse)}</p>
          </div>
        );
      }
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
