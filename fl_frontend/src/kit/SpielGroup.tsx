import { stacked } from "./cardStyles";
import { GroupHead } from "./GroupHead";
import { SpielList, spielSubgrid } from "./SpielRow";

import type { Copy } from "@/core/copy";
import type { SpielRowProps } from "./SpielRow";

/** Where a group's match takes its columns: its own row's, or, `outer`, the list of groups'. */
type Columns = "own" | "outer";

/** The group's box: a part handing on the list of groups' columns, its head across them, where it takes them. */
const groupBox = (columns: Columns) => (columns === "outer" ? spielSubgrid({ class: `${stacked()} *:col-span-full` }) : stacked());

/**
 * Matches under one head, such as the season card's last and next matches, the head set as a column head rather than
 * as part of the rows' date lines.
 */
export function SpielGroup({
  head,
  spiele,
  columns = "own",
  level = 3,
}: {
  head: Copy;
  spiele: ReadonlyArray<SpielRowProps & { id: string }>;
  columns?: Columns;
  /** The head's rung. */
  level?: 2 | 3;
}) {
  return (
    <section className={groupBox(columns)}>
      <GroupHead
        text={head}
        inset="rows"
        level={level}
      />
      <SpielList
        matches={spiele}
        bare
        columns={columns}
      />
    </section>
  );
}
