import { formatNumber } from "@/core/format";
import { SPIELORDNUNG_AS_OF } from "@/core/league";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { ClassicPage, PageHead } from "@/kit/ClassicPage";
import { Prose } from "@/kit/Prose";
import { Table } from "@/kit/Table";
import { pageMetadata } from "@/shared/utils/metadata";

import type { Copy } from "@/core/copy";
import type { ProseSection } from "@/kit/Prose";

const { spielordnung } = SERVER_COPY.legal;

export const metadata = pageMetadata(ROUTES.spielordnung, { description: SERVER_COPY.description.spielordnung });

/** A part of numbered points, numbered as the agreement numbers them. */
const numbered = ({ heading, points }: { heading: Copy; points: readonly Copy[] }): ProseSection => ({
  heading,
  blocks: [{ kind: "list", ordered: true, items: points.map((point) => [point]) }],
});

export default function SpielordnungPage() {
  const { turnierformat, spielberechtigung, spielregeln, punkte, verhalten } = spielordnung;
  return (
    <ClassicPage width="form">
      <PageHead
        title={spielordnung.title}
        lead={[spielordnung.preamble]}
        date={spielordnung.dated(SPIELORDNUNG_AS_OF)}
      />
      <Prose
        sections={[
          numbered(turnierformat),
          numbered(spielberechtigung),
          numbered(spielregeln),
          {
            heading: punkte.heading,
            blocks: [
              {
                kind: "table",
                table: (
                  <Table
                    label={punkte.heading}
                    nameLabel={punkte.ergebnis}
                    columns={[{ key: "punkte", label: punkte.punkte, figures: true, width: "count" }]}
                    rows={punkte.rows.map((row) => ({
                      id: row.ergebnis,
                      name: row.ergebnis,
                      cells: { punkte: { record: formatNumber(row.punkte) } },
                    }))}
                    // Its rows are fixed, so this state never shows; every table names one.
                    empty={{ kind: "none", plural: punkte.punkte }}
                    prose
                  />
                ),
              },
              { kind: "paragraph", text: [punkte.tiebreak] },
            ],
          },
          numbered(verhalten),
        ]}
      />
    </ClassicPage>
  );
}
