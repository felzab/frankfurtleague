import { Callout } from "./Callout";
import { EmptyBox } from "./EmptyState";
import { Facts } from "./Facts";
import { formColumn, RailPage } from "./RailFrame";
import { SeatRows } from "./SeatRows";
import { SectionTitle } from "./Section";
import { SpielCards } from "./SpielCards";
import { SpielEvents } from "./SpielEvents";
import { SpielHead } from "./SpielHead";
import { StatTiles } from "./StatTiles";
import { Timeline } from "./Timeline";
import { tv } from "./tv";

import type { Copy, RecordText } from "@/core/copy";
import type { ComponentProps, ReactElement } from "react";
import type { ChipProps } from "./Chip";
import type { EmptyStateProps } from "./EmptyState";
import type { Fact } from "./Facts";
import type { PageTitle } from "./RailFrame";
import type { SeatRow } from "./SeatRows";
import type { SpielHeadProps } from "./SpielHead";
import type { SpielRowProps } from "./SpielRow";
import type { Checkpoint } from "./Timeline";

type GroupContent =
  | { kind: "facts"; facts: ReadonlyArray<Fact> }
  /** A record's figures at a glance, each in its tile. */
  | { kind: "tiles"; tiles: ComponentProps<typeof StatTiles> }
  /** A club's matches in their order along the dotted line, or why there are none yet. */
  | { kind: "timeline"; label: Copy; items: readonly Checkpoint[]; empty: EmptyStateProps }
  /** A match's goals and cards under its two clubs, or why there are none yet. */
  | ({ kind: "events"; empty: EmptyStateProps } & ComponentProps<typeof SpielEvents>)
  /** Matches each in a card of its own under its head, such as a club's matches under their matchdays. */
  | { kind: "spiele"; spiele: ReadonlyArray<{ head: Copy; spiel: SpielRowProps & { id: string } }>; empty: EmptyStateProps }
  /** A record's seats, each its person and the page's acts on them. */
  | { kind: "seats"; label: Copy; rows: ReadonlyArray<SeatRow> }
  /** Cards each folded behind its head, such as a match's line-ups, or, `null`, why there are none yet. */
  | { kind: "folds"; folds: ReactElement | null; empty: EmptyStateProps }
  /** A kit block the page places itself, such as a mail's preview. */
  | { kind: "drawn"; content: ReactElement };

/**
 * One group of a read page, under its title; a group whose content names itself, its tiles or its folded card's head,
 * may stand without one.
 */
type ReadGroup = {
  title?: Copy;
  /** A control at the title's end, such as the calendar subscription over a club's matches. */
  end?: ReactElement;
} & GroupContent;

export type ReadRecord = {
  /** The record names the page. */
  title: PageTitle;
  chip?: ChipProps;
  /** What the record's status leaves unsaid and its reader must not miss, after the chip. */
  flag?: ChipProps;
  /**
   * A match's own head over the groups, the one its pop-up shows: the matchday over the pairing and its
   * score, and what befell the match where something did, which says how it counts.
   */
  spiel?: { head: SpielHeadProps; sonderereignis: { title: Copy; text?: Copy } | null };
  /** A club's head over the groups, and its exit where it has left the season. */
  team?: { head: ReactElement; austritt: { title: Copy; text: RecordText } | null };
  /** The first group goes without a title where it is the page's only one: the page's own title names it. */
  groups: readonly [ReadGroup, ...ReadGroup[]];
  /** The decision's acts, the kit's buttons and the dialogs they open, under the first group. */
  acts?: ReadonlyArray<ReactElement>;
};

const readActs = tv({ base: "grid gap-3 lg:flex lg:flex-wrap lg:items-center" });

const column = tv({
  variants: { width: { form: formColumn(), content: "grid w-full gap-6" } },
  defaultVariants: { width: "form" },
});

type ReadWidth = "form" | "content";

function GroupTitle({ title, end }: Pick<ReadGroup, "title" | "end">) {
  if (title === undefined) return null;
  if (end === undefined) return <SectionTitle text={title} />;
  return (
    <div className="flex items-center justify-between gap-3">
      <SectionTitle text={title} />
      {end}
    </div>
  );
}

function GroupBody({ group }: { group: GroupContent }) {
  switch (group.kind) {
    case "facts":
      return <Facts facts={group.facts} />;
    case "tiles":
      return <StatTiles {...group.tiles} />;
    case "timeline":
      return group.items.length === 0 ? (
        <EmptyBox {...group.empty} />
      ) : (
        <Timeline
          label={group.label}
          items={group.items}
        />
      );
    case "events":
      return group.items.length === 0 ? (
        <EmptyBox {...group.empty} />
      ) : (
        <SpielEvents
          label={group.label}
          teams={group.teams}
          items={group.items}
        />
      );
    case "spiele":
      return group.spiele.length === 0 ? (
        <EmptyBox {...group.empty} />
      ) : (
        // Each matchday's head stands under the group's own title, a rung below it.
        <SpielCards
          groups={group.spiele}
          level={3}
        />
      );
    case "seats":
      return (
        <SeatRows
          label={group.label}
          rows={group.rows}
        />
      );
    case "folds":
      return group.folds ?? <EmptyBox {...group.empty} />;
    case "drawn":
      return group.content;
  }
}

/**
 * A record shown without editing, its groups one under another, the decision's acts under the first group, which holds
 * the facts the decision reads.
 */
export async function ReadPage({ scope, width, record }: { scope: "saison" | "area"; width?: ReadWidth; record: Promise<ReadRecord> }) {
  const { title, chip, flag, spiel, team, groups, acts } = await record;
  const [first, ...rest] = groups;
  return (
    <RailPage
      scope={scope}
      title={title}
      chip={chip}
      flag={flag}>
      <div className={column({ width })}>
        {spiel !== undefined && (
          <div className="grid gap-3">
            <SpielHead
              {...spiel.head}
              placement="page"
            />
            {spiel.sonderereignis !== null && (
              <Callout
                tone="danger"
                title={spiel.sonderereignis.title}
                text={spiel.sonderereignis.text}
              />
            )}
          </div>
        )}
        {team !== undefined && (
          <div className="grid gap-3">
            {team.head}
            {team.austritt !== null && (
              <Callout
                tone="danger"
                title={team.austritt.title}
                text={team.austritt.text}
              />
            )}
          </div>
        )}
        <section className="grid gap-3">
          <GroupTitle
            title={first.title}
            end={first.end}
          />
          <GroupBody group={first} />
          {acts !== undefined && acts.length > 0 && <div className={readActs()}>{acts}</div>}
        </section>
        {rest.map((group, index) => (
          <section
            key={group.title ?? index}
            className="grid gap-3">
            <GroupTitle
              title={group.title}
              end={group.end}
            />
            <GroupBody group={group} />
          </section>
        ))}
      </div>
    </RailPage>
  );
}
