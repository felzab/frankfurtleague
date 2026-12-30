import { cacheLife, cacheTag } from "next/cache";

import { saisonsGetLanding } from "@/core/generated/client/sdk";
import { SITE_CACHE_TAG } from "@/core/siteCache";
import { platzOf } from "@/features/saisons/platzOf";
import { countdownOf } from "@/features/saisons/stages";
import { flatSpielRowOf } from "@/features/spiele/blocks";

import type { FLLandingResponse } from "@/core/generated/client/types";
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

export function stateOf(saison: LandingSaison): SaisonState {
  switch (saison.state) {
    case "before_start":
      return countdownOf(saison.starts_at, saison.opening_spiel);
    case "running":
      return {
        kind: "running",
        last: saison.recent.map((spiel) => flatSpielRowOf(spiel)),
        next: saison.upcoming.map((spiel) => flatSpielRowOf(spiel)),
      };
    case "decided": {
      const [first, second, third, fourth] = saison.podium;
      return { kind: "decided", plaetze: [platzOf(first), platzOf(second), platzOf(third), platzOf(fourth)] };
    }
  }
}
