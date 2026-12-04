import { cardSurface } from "./cardStyles";
import { SpielGroup } from "./SpielGroup";
import { spielColumns, spielSubgrid } from "./SpielRow";
import { tv } from "./tv";

import type { Copy } from "@/core/copy";
import type { SpielRowProps } from "./SpielRow";

/** A group's own box, handing the list's columns on to its match; a container would stop them. */
const spielCard = tv({ base: cardSurface({ class: `overflow-hidden ${spielSubgrid()}` }) });

/**
 * A club's matches each in its own box under its matchday's head, the list holding their columns so every score stands
 * at one x down the list.
 */
export function SpielCards({
  groups,
  level = 2,
}: {
  groups: ReadonlyArray<{ head: Copy; spiel: SpielRowProps & { id: string } }>;
  /** Each matchday's head's rung: 2 directly under a list page's title, 3 under a read page's group title. */
  level?: 2 | 3;
}) {
  return (
    <div className={spielColumns({ class: "@container gap-y-3" })}>
      {groups.map((group) => (
        <div
          key={group.spiel.id}
          className={spielCard()}>
          <SpielGroup
            head={group.head}
            spiele={[group.spiel]}
            columns="outer"
            level={level}
          />
        </div>
      ))}
    </div>
  );
}
