import { connection } from "next/server";

import { dayOf, formatPeriod } from "@/core/format";
import { ROUTES, SAISON_PAGES } from "@/core/routes";
import { getSaisonFrame } from "@/features/saisons/queries";
import { standardSaisonOf } from "@/features/saisons/resolvers";
import { GuardedRailFrame } from "@/kit/GuardedRailFrame";

import type { Saisons } from "@/kit/FrameNav";
import type { ReactNode } from "react";

const GROUPS = [
  {
    entries: SAISON_PAGES.map((page) => ({
      id: page,
      label: ROUTES[page].title,
      saison: page,
      icon: page === "saison" ? ("overview" as const) : page,
    })),
  },
];

const BAR = ["saison", "spielplan", "kORunde", "tabelle"] as const satisfies ReadonlyArray<(typeof SAISON_PAGES)[number]>;

/**
 * `null` while the league has no season. Read at request time, so the frame's prerendered shell holds none: the image's
 * build reaches no backend.
 */
async function readSaisons(): Promise<Saisons | null> {
  await connection();
  const frame = await getSaisonFrame();
  const standard = standardSaisonOf(frame);
  if (standard === null) return null;
  return {
    entries: frame.saisons.map((saison) => ({ id: saison.id, span: formatPeriod(dayOf(saison.start_date), dayOf(saison.end_date)) })),
    standard,
  };
}

/**
 * The frame stands above the `[saison]` segment, so a season switch remounts the page alone, and it reads the season
 * from the address on the client, so nothing here waits.
 */
export default function SaisonsLayout({ children }: { children: ReactNode }) {
  return (
    // A failed read of the frame's own is answered in the rail frame: this segment's `error.tsx` stands inside this layout.
    <GuardedRailFrame
      groups={GROUPS}
      bar={BAR}
      saison={{ saisons: readSaisons(), home: "saison" }}
      foot={{ kind: "signIn", href: ROUTES.signIn.path() }}>
      {children}
    </GuardedRailFrame>
  );
}
