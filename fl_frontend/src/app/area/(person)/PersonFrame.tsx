import { COPY } from "@/core/copy/shared";
import { ROLE_ROOTS, ROUTES } from "@/core/routes";
import { readAccount } from "@/features/account/account";
import { readOwnSaisons } from "@/features/roles/queries";
import { GuardedRailFrame } from "@/kit/GuardedRailFrame";

import type { Copy } from "@/core/copy";
import type { FrameSaisons, RailGroup } from "@/kit/FrameNav";
import type { ReactNode } from "react";

type PersonSaisons = Extract<FrameSaisons, { saisons: unknown }>;

/** `withoutSaison` is where „Übersicht“ leads while the person's records stand in no season. */
type Frame = {
  groups: RailGroup[];
  role?: Copy;
  saison?: Pick<PersonSaisons, "home" | "withoutSaison">;
};

const FRAMES = {
  landing: {
    groups: [{ entries: [{ id: "overview", label: ROUTES.areaRoles.title, href: ROUTES.area.path(), icon: "overview" }] }],
  },
  spieler: {
    groups: [
      {
        entries: [
          { id: "overview", label: ROUTES.spielerOverview.title, saison: "spielerOverview", icon: "overview" },
          { id: "guide", label: COPY.template.guide, href: ROUTES.guideSpieler.path(), icon: "guide" },
        ],
      },
    ],
    role: COPY.shared.spieler,
    saison: { home: "spielerOverview", withoutSaison: ROLE_ROOTS.spielerOverview },
  },
  schiedsrichter: {
    groups: [
      {
        entries: [
          { id: "overview", label: ROUTES.schiedsrichterOverview.title, saison: "schiedsrichterOverview", icon: "overview" },
          { id: "guide", label: COPY.template.guide, href: ROUTES.guideSchiedsrichter.path(), icon: "guide" },
        ],
      },
    ],
    role: COPY.shared.schiedsrichter,
    saison: { home: "schiedsrichterOverview", withoutSaison: ROLE_ROOTS.schiedsrichterOverview },
  },
} as const satisfies Record<string, Frame>;

const BAR = ["overview"] as const;

/**
 * Each place's frame is a layout above the season of its address, whose subtree Next keys on its value, so a season
 * switch remounts the page alone and keeps the frame.
 */
export function PersonFrame({ place, children }: { place: keyof typeof FRAMES; children: ReactNode }) {
  const frame: Frame = FRAMES[place];
  return (
    <GuardedRailFrame
      groups={frame.groups}
      bar={BAR}
      saison={place === "landing" ? undefined : { saisons: readOwnSaisons(place), ...FRAMES[place].saison }}
      foot={{ kind: "account", account: readAccount(frame.role) }}>
      {children}
    </GuardedRailFrame>
  );
}
