import { getAdminSession } from "@/core/auth/guards";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatPeriod } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { getSubjectSession } from "@/core/subject";
import { readAccount } from "@/features/account/account";
import { getAdminSaisons } from "@/features/saisons/queries";
import { selectSaison } from "@/features/saisons/resolvers";
import { GuardedRailFrame } from "@/kit/GuardedRailFrame";

import type { Copy } from "@/core/copy";
import type { RailGroup, Saisons } from "@/kit/FrameNav";
import type { ReactNode } from "react";

/** A season's page takes the season the page works in, which the frame reads from the address. */
const RAIL_GROUPS: RailGroup[] = [
  {
    entries: [{ id: "overview", label: ROUTES.adminOverview.title, saison: "adminOverview", icon: "overview" }],
  },
  {
    heading: ADMIN_COPY.group.saisonsAndSpiele,
    entries: [
      { id: "saisons", label: ROUTES.adminSaisons.title, href: ROUTES.adminSaisons.path(), icon: "saisons" },
      { id: "spiele", label: ROUTES.adminSpiele.title, saison: "adminSpiele", icon: "spielplan" },
      { id: "spielorte", label: ROUTES.adminSpielorte.title, href: ROUTES.adminSpielorte.path(), icon: "spielorte" },
      {
        id: "schiedsrichter",
        label: ROUTES.adminSchiedsrichter.title,
        href: ROUTES.adminSchiedsrichter.path(),
        icon: "schiedsrichter",
      },
    ],
  },
  {
    heading: ADMIN_COPY.group.schulenAndSpieler,
    entries: [
      { id: "bewerbungen", label: ROUTES.adminBewerbungen.title, saison: "adminBewerbungen", icon: "bewerbungen" },
      { id: "teams", label: ROUTES.adminTeams.title, saison: "adminTeams", icon: "teams" },
      { id: "spieler", label: ROUTES.adminSpieler.title, saison: "adminSpieler", icon: "spieler" },
    ],
  },
  {
    heading: ADMIN_COPY.group.accessAndPrivacy,
    entries: [
      {
        id: "administrators",
        label: ROUTES.adminAdministrators.title,
        href: ROUTES.adminAdministrators.path(),
        icon: "administrators",
      },
      { id: "banList", label: ROUTES.adminBanList.title, href: ROUTES.adminBanList.path(), icon: "banList" },
      { id: "reports", label: ROUTES.adminReports.title, href: ROUTES.adminReports.path(), icon: "report" },
      { id: "erasures", label: ROUTES.adminErasures.title, href: ROUTES.adminErasures.path(), icon: "erasures" },
      { id: "withdrawals", label: ROUTES.adminWithdrawals.title, href: ROUTES.adminWithdrawals.path(), icon: "withdrawals" },
      {
        id: "addressChanges",
        label: ROUTES.adminAddressChanges.title,
        href: ROUTES.adminAddressChanges.path(),
        icon: "email",
      },
      { id: "mails", label: ROUTES.adminMails.title, href: ROUTES.adminMails.path(), icon: "mails" },
      { id: "action_log", label: ROUTES.adminActionLog.title, href: ROUTES.adminActionLog.path(), icon: "log" },
    ],
  },
];

/** The phone bar's pages, before „Mehr“. */
const BAR = ["overview", "spiele", "teams"] as const;

/**
 * Nothing here judges a page, since a redirect thrown in a frame unmounts it whole; the account and the seasons are
 * handed down unawaited, so they run beside the page's own reads.
 */
export default function AdminLayout({ children }: { children: ReactNode }) {
  // One judgement for both reads.
  const session = getAdminSession();

  return (
    <GuardedRailFrame
      groups={RAIL_GROUPS}
      bar={BAR}
      // A league-wide page has no counterpart in another season, so a switch there lands on the season's Übersicht.
      saison={{ saisons: readSaisons(session), home: "adminOverview", withoutSaison: ROUTES.adminSaisons.path() }}
      foot={{
        kind: "account",
        account: session.then(async (served) => (served === null ? null : readAccount(await tierOf()))),
      }}>
      {children}
    </GuardedRailFrame>
  );
}

/** The account row's line, naming the owner's tier, so the one person holding it reads it on every page. */
async function tierOf(): Promise<Copy> {
  return (await getSubjectSession())?.records.admin_tier === "owner" ? COPY.shared.owner : COPY.shared.administration;
}

type Session = Promise<{ user: { email: string } } | null>;

/**
 * `null` for a league holding none, and for a session turned away, which the list's read would redirect from inside the
 * frame.
 */
async function readSaisons(session: Session): Promise<Saisons | null> {
  if ((await session) === null) return null;
  const { saisons } = await getAdminSaisons();
  const standard = selectSaison(saisons);
  if (standard === undefined) return null;
  return {
    entries: saisons.map((entry) => ({ id: entry.id, span: formatPeriod(dayOf(entry.start_date), dayOf(entry.end_date)) })),
    standard: standard.id,
  };
}
