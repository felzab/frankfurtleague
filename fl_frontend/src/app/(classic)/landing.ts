import { cacheLife, cacheTag } from "next/cache";

import { COPY } from "@/core/copy/shared";
import { dayOf, timeOf } from "@/core/format";
import { saisonsGetLanding } from "@/core/generated/client/sdk";
import { SITE_CACHE_TAG } from "@/core/siteCache";
import { flatSpielRowOf, sonderereignisChipOf } from "@/features/spiele/blocks";

import type { FLLandingResponse, FLLandingSide } from "@/core/generated/client/types";
import type { Platz } from "@/kit/Podium";
import type { SaisonBlock } from "@/kit/SaisonBlock";
import type { ComponentProps } from "react";

export type LandingSaison = NonNullable<FLLandingResponse["saison"]>;

type SaisonState = ComponentProps<typeof SaisonBlock>["state"];

/** The site-wide tag lets a save clear the read, and the `minutes` lifetime bounds a change no save makes. */
export async function readLanding(): Promise<FLLandingResponse> {
  "use cache";

  cacheTag(SITE_CACHE_TAG);
  cacheLife("minutes");

  return saisonsGetLanding();
}

const plaqueOf = (side: FLLandingSide | null) => (side === null ? null : { record: side.shorthand });

/** A podium place is `null` where its club has left the season. */
const teamOf = (side: FLLandingSide | null): Platz =>
  side === null ? null : { name: { record: side.name }, plaque: { record: side.shorthand } };

export function stateOf(saison: LandingSaison): SaisonState {
  switch (saison.state) {
    case "before_start": {
      const spiel = saison.opening_spiel;
      return {
        kind: "countdown",
        start: saison.starts_at,
        ...(spiel === null
          ? {}
          : {
              opening: {
                when: COPY.spielplan.when(dayOf(spiel.date), timeOf(spiel.time)),
                spieltag: COPY.shared.spieltag(spiel.spieltag_position),
                team1: plaqueOf(spiel.team1),
                team2: plaqueOf(spiel.team2),
                ...(spiel.sonderereignis === null
                  ? {}
                  : { sonderereignis: sonderereignisChipOf(spiel.sonderereignis, spiel.team1?.name ?? null, spiel.team2?.name ?? null) }),
              },
            }),
      };
    }
    case "running":
      return {
        kind: "running",
        last: saison.recent.map((spiel) => flatSpielRowOf(spiel)),
        next: saison.upcoming.map((spiel) => flatSpielRowOf(spiel)),
      };
    case "decided": {
      const [first, second, third, fourth] = saison.podium;
      return { kind: "decided", plaetze: [teamOf(first), teamOf(second), teamOf(third), teamOf(fourth)] };
    }
  }
}
