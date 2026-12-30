import { COPY } from "@/core/copy/shared";
import { CardActRow } from "@/kit/Card";
import { Section } from "@/kit/Section";

import type { CardActRowProps } from "@/kit/Card";

/** An editor's section of the matches still to come that book its record, edge to edge as a list of records is; none, no section. */
export const spieleSection = (spiele: ReadonlyArray<CardActRowProps & { id: string }>) =>
  spiele.length === 0
    ? []
    : [
        {
          id: "spiele",
          block: (
            <Section
              title={COPY.page.spiele}
              list={spiele.map(({ id, ...row }) => (
                <CardActRow
                  key={id}
                  {...row}
                />
              ))}
            />
          ),
        },
      ];
