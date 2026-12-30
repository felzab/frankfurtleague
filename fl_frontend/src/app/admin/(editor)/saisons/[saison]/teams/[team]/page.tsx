import { notFound } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { getAdminHolder } from "@/core/auth/guards";
import { now } from "@/core/clock";
import { frontend_config } from "@/core/config";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayIn, dayOf, formatDate } from "@/core/format";
import { registrierungLinkTo, ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { removePicture } from "@/features/reports/removalActs";
import { RemovalDialog } from "@/features/reports/RemovalDialog";
import { NOT_RELEASED_CHIP } from "@/features/spieler/rowChip";
import { personName } from "@/features/spieler/spielerName";
import { gruppeOptions, trikotOptions } from "@/features/teams/options";
import { getTeamSaisonAdmin } from "@/features/teams/queries";
import { adminTeamChip } from "@/features/teams/team";
import { adminIdParamOf } from "@/shared/utils/adminRead";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { sendLockOf } from "../../sendLock";
import { linkFactsOf } from "./linkFacts";
import { saveTeam } from "./saveTeam";
import { seatsOf } from "./seats";
import { recordAustritt, writeSeat } from "./teamActs";
import { TeamEditor } from "./TeamEditor";
import { valuesOf } from "./teamValues";

import type { FLTeamLinkState, FLTeamMembership, FLTeamSaisonAdminResponse } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";
import type { Metadata } from "next";
import type { TeamRow } from "./TeamEditor";

type Props = PageProps<"/admin/saisons/[saison]/teams/[team]">;

const WORDS = ADMIN_COPY.team;

/** The club the address names in its season, retired or not: `null` for a malformed id and for one no record holds. */
async function find(params: Props["params"]) {
  const [{ saison }, id] = await Promise.all([params, adminIdParamOf(params, "team")]);
  return id === null ? null : getTeamSaisonAdmin(id, saison);
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(find(params), ({ team, saison }) =>
    pageMetadata(ROUTES.adminTeam, ROUTES.adminTeam.path(saison.id, team.id), { title: { record: team.name } }),
  );
}

/** The boxes of the club's row of the season, each lock read off what its write would refuse. */
function rowOf(read: FLTeamSaisonAdminResponse, membership: FLTeamMembership, link: FLTeamLinkState): TeamRow {
  const { saison, gruppen, gruppe_locked: drawn, taken_trikot_farben: taken } = read;
  const austritt = membership.austritt;
  const stands = austritt === null ? null : COPY.shared.austritt[austritt.type];
  return {
    saisonTitle: COPY.shared.saisonName(saison.id),
    gruppen: gruppeOptions(gruppen, membership.gruppe),
    // The exit fixes the group whether or not a draw stands too, so the lock says the one reason for both fields.
    gruppeLocked: austritt !== null ? "departed" : drawn ? "bySpielplan" : null,
    colours: trikotOptions(taken),
    colourLocked: austritt !== null ? "departed" : null,
    austritt:
      austritt === null || stands === null
        ? null
        : [
            { label: ADMIN_COPY.kind, value: stands.label },
            { label: WORDS.austrittFrom, value: { record: formatDate(dayOf(austritt.date)) }, figures: true },
            { label: COPY.shared.reason, value: { record: austritt.reason } },
          ],
    version: membership.version,
    seats: seatsOf(membership),
    invitation: {
      facts: linkFactsOf(link, saison),
      live:
        link.invitation === null
          ? null
          : { id: link.invitation.id, link: registrierungLinkTo(new URL(frontend_config.AUTH_URL).origin, link.invitation.token) },
      sendLocked: sendLockOf({ end: saison.registrierung_end, isActive: saison.status === "active", paused: link.paused }),
    },
    waiting: read.kader_waiting.map((pupil) => ({
      id: pupil.spieler_id,
      href: ROUTES.adminSpielerRecord.path(saison.id, pupil.spieler_id),
      name: { record: personName(pupil) },
      chip: NOT_RELEASED_CHIP,
      line: COPY.shared.line([
        pupil.stufe === null ? null : { record: pupil.stufe },
        pupil.is_nachnominiert ? COPY.shared.state.nominee : null,
      ]),
    })),
    ...(austritt === null ? {} : { departed: true }),
    austrittSetup: {
      stands: austritt === null ? null : { type: austritt.type, reason: austritt.reason, date: dayOf(austritt.date) },
      today: dayIn(now()),
      ...(saison.begun ? { earliest: dayOf(saison.start_date) } : {}),
      ...(drawn || saison.begun ? {} : { locked: WORDS.austrittUntilSpielplan }),
    },
  };
}

export default async function TeamEditorPage({ params }: Props) {
  const [read, holder] = await Promise.all([find(params), getAdminHolder()]);
  if (read === null) notFound();

  const { team, saison, membership, link, logo_id: logo, retire_blocked_by: blocked } = read;
  const retired = team.inactive_since !== null;
  const row = membership === null || link === null ? null : rowOf(read, membership, link);
  const closed = retired ? SERVER_COPY.refusalLine.team_retired : saison.status === "past" ? SERVER_COPY.refusalLine.saison_past : undefined;
  const chip: ChipProps =
    !retired && membership === null
      ? { tone: "neutral", label: WORDS.outside }
      : adminTeamChip(team.inactive_since, membership?.austritt?.type ?? null);

  return (
    <TeamEditor
      team={team.id}
      saison={saison.id}
      title={{ record: team.name }}
      chip={chip}
      {...(closed === undefined ? {} : { closed })}
      record={{ id: team.id, version: read.version, values: valuesOf(team, membership) }}
      rules={boxRulesOf(saveTeam)}
      seatRules={boxRulesOf(writeSeat)}
      holder={holder}
      logo={
        <RemovalDialog
          kind="team"
          id={logo}
          rules={boxRulesOf(removePicture)}
        />
      }
      austrittRules={boxRulesOf(recordAustritt)}
      retirement={retired ? { kind: "reactivate" } : { kind: "retire", ...(blocked === null ? {} : { locked: WORDS.retireLocked }) }}
      row={row}
    />
  );
}
