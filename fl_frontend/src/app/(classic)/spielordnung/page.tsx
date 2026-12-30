import { formatNumber } from "@/core/format";
import { SPIELORDNUNG_AS_OF } from "@/core/league";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { ReadingPage } from "@/kit/Prose";
import { Table } from "@/kit/Table";
import { pageMetadata } from "@/shared/utils/metadata";

import type { Copy } from "@/core/copy";
import type { ProseSection } from "@/kit/Prose";

const { spielordnung } = SERVER_COPY.legal;

export const metadata = pageMetadata(ROUTES.spielordnung, { description: SERVER_COPY.description.spielordnung });

/** A part of numbered points, numbered as the agreement numbers them. */
const numbered = ({ heading, items }: { heading: Copy; items: readonly Copy[] }): ProseSection => ({
  heading,
  blocks: [{ kind: "list", ordered: true, items: items.map((item) => [item]) }],
});

export default function SpielordnungPage() {
  const { format, eligibility, play, scoring, conduct } = spielordnung;
  return (
    <ReadingPage
      title={spielordnung.title}
      lead={[spielordnung.preamble]}
      date={spielordnung.dated(SPIELORDNUNG_AS_OF)}
      sections={[
        numbered(format),
        numbered(eligibility),
        numbered(play),
        {
          heading: scoring.heading,
          blocks: [
            {
              kind: "placed",
              flush: true,
              part: (
                <Table
                  bare
                  label={scoring.heading}
                  nameLabel={scoring.ergebnis}
                  columns={[{ key: "points", label: scoring.punkte, figures: true, width: "count" }]}
                  rows={scoring.rows.map((row) => ({
                    id: row.ergebnis,
                    name: row.ergebnis,
                    cells: { points: { record: formatNumber(row.points) } },
                  }))}
                  // Its rows are fixed, so this state never shows; every table names one.
                  empty={{ kind: "none", plural: scoring.punkte }}
                  prose
                />
              ),
            },
            { kind: "paragraph", text: [scoring.tiebreak] },
          ],
        },
        numbered(conduct),
      ]}
    />
  );
}
