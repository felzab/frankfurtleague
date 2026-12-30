import { COPY } from "@/core/copy/shared";
import { dayOf, formatPeriod } from "@/core/format";
import { rolesOf } from "@/core/roles";
import { ROUTES } from "@/core/routes";
import { getSubjectSession } from "@/core/subject";
import { readAccount } from "@/features/account/account";
import { standardSaisonOf } from "@/features/roles/places";
import { GuardedRailFrame } from "@/kit/GuardedRailFrame";

import type { TeamSeat } from "@/features/roles/personGuards";
import type { FrameSaisons, RailGroup } from "@/kit/FrameNav";
import type { ReactNode } from "react";

/** Each entry names its route alone, which the frame fills in with the team and the season of the address. */
const RAIL_GROUPS: RailGroup[] = [
  {
    entries: [
      { id: "overview", label: ROUTES.teamOverview.title, team: "teamOverview", icon: "overview" },
      { id: "spiele", label: ROUTES.teamSpiele.title, team: "teamSpiele", icon: "spielplan" },
      { id: "kader", label: ROUTES.teamKader.title, team: "teamKader", icon: "teams" },
      { id: "registrierungen", label: ROUTES.teamRegistrierungen.title, team: "teamRegistrierungen", icon: "registrierungen" },
      { id: "logo", label: ROUTES.teamLogo.title, team: "teamLogo", icon: "logo" },
      { id: "guide", label: COPY.template.guide, href: ROUTES.guideKontakt.path(), icon: "guide" },
    ],
  },
];

/** A bar label is one short word, never wrapped or cut, so „Registrierungen“ stands under „Mehr“, as the rarely opened „Logo“ does. */
const BAR = ["overview", "spiele", "kader"] as const;

type Teams = Extract<FrameSaisons, { teams: unknown }>["teams"];

/** None for a session turned away, whose page sends it to sign in. */
async function readTeams(): Teams {
  const subject = await getSubjectSession();
  if (subject === null) return [];

  const byTeam = new Map<string, [TeamSeat, ...TeamSeat[]]>();
  for (const role of rolesOf(subject).roles) {
    if (role.kind !== "kontakt") continue;
    const held = byTeam.get(role.team_id);
    if (held === undefined) byTeam.set(role.team_id, [role]);
    else held.push(role);
  }

  return [...byTeam].map(([team, held]) => {
    const newerFirst = (one: TeamSeat, other: TeamSeat) => other.saison_id.localeCompare(one.saison_id);
    // One seat a season: a person holding two seats on one row holds one season there.
    const saisons = [...new Map(held.map((seat) => [seat.saison_id, seat])).values()].sort(newerFirst);
    return {
      team,
      entries: saisons.map((seat) => ({
        id: seat.saison_id,
        span: formatPeriod(dayOf(seat.saison_start_date), dayOf(seat.saison_end_date)),
      })),
      // The season the person's place of the team opens on, so the landing and the button agree.
      standard: standardSaisonOf(held),
    };
  });
}

/**
 * The frame judges no page, since each team page's read asks for the person's seat itself, and it stands above the
 * team and the season, so a switch of either remounts the page alone while its menus read both from the address.
 */
export default function TeamLayout({ children }: { children: ReactNode }) {
  return (
    // A failed read of the frame's own is answered in the rail frame: this segment's `error.tsx` stands inside this layout.
    <GuardedRailFrame
      groups={RAIL_GROUPS}
      bar={BAR}
      saison={{ teams: readTeams(), home: "teamOverview" }}
      // The row's second line is the place's own, the team's Kürzel and the seats held there: the frame names no team.
      foot={{ kind: "account", account: readAccount() }}>
      {children}
    </GuardedRailFrame>
  );
}
