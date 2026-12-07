import { Fragment } from "react";

import { formatNumber } from "@/core/format";

/** A club's won, drawn and lost counts, the drawn ones told apart by their shoot-out where the group phase plays one. */
export type Counts =
  | readonly [won: number, drawn: number, lost: number]
  | readonly [won: number, wonElfmeterschiessen: number, lostElfmeterschiessen: number, lost: number];

/** The hyphen between a record's counts, „3-1-0“, as its head „S-U-N“ joins their letters. */
const RECORD_JOIN = "-";

/** The first count's colour a win's, the last one's a loss's, and every count between them a draw's. */
const hueOf = (index: number, { length }: Counts) => (index === 0 ? "text-success" : index === length - 1 ? "text-danger" : "text-warn");

/**
 * A club's won, drawn and lost counts, „3-1-0“, each in its own colour, the hyphens between them in the text's.
 */
export function RecordFigures({ counts }: { counts: Counts }) {
  return counts.map((count, index) => (
    // A count's place is its identity: the counts are fixed in number and order.
    <Fragment key={index}>
      {index > 0 && RECORD_JOIN}
      <span className={`font-semibold ${hueOf(index, counts)}`}>{formatNumber(count)}</span>
    </Fragment>
  ));
}
