import { notFound } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { COPY } from "@/core/copy/shared";
import { ContractBreakError } from "@/core/errors";
import { dayOf, timeOf } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { getAufstellung } from "@/features/aufstellungen/queries";
import { AUFSTELLUNG_WORDS, CLOSED_AUFSTELLUNG_WORDS, spielerOf } from "@/features/aufstellungen/spieler";
import { sonderereignisChipOf, spielName, spieltagOf } from "@/features/spiele/blocks";
import { StatusPage } from "@/kit/StatusPage";
import { adminIdParamOf } from "@/shared/utils/adminRead";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { AdminAufstellung } from "./AdminAufstellung";
import { saveAufstellung } from "./saveAufstellung";

import type { Copy } from "@/core/copy";
import type { FLAufstellungResponse } from "@/core/generated/client/types";
import type { Metadata } from "next";

type Props = PageProps<"/admin/saisons/[saison]/spiele/[spiel]/aufstellung/[team]">;

/** `null` too for a match that does not field the club, or one of another season than the address names. */
async function findAufstellung(params: Props["params"]): Promise<FLAufstellungResponse | null> {
  const spiel = await adminIdParamOf(params, "spiel");
  const team = await adminIdParamOf(params, "team");
  const { saison } = await params;
  const found = spiel === null || team === null ? null : await getAufstellung(spiel, team);
  return found === null || found.spiel.saison_id !== saison ? null : found;
}

function titleOf({ spiel, team_id }: FLAufstellungResponse): Copy {
  const team = [spiel.team1, spiel.team2].find((side) => side?.team_id === team_id);
  if (team === undefined || team === null) throw new ContractBreakError("A line-up's read named a club its fixture does not field.");
  return ROUTES.adminAufstellung.title({ record: team.name });
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(findAufstellung(params), (found) =>
    pageMetadata(ROUTES.adminAufstellung, ROUTES.adminAufstellung.path(found.spiel.saison_id, found.spiel.spiel_id, found.team_id), {
      title: titleOf(found),
    }),
  );
}

/** No due day, since the league enters a line-up whenever the match has its slot. */
function leadOf({ spiel }: FLAufstellungResponse): Copy {
  return COPY.shared.line([
    spielName(spiel.team1?.name ?? null, spiel.team2?.name ?? null),
    spieltagOf(spiel, spiel),
    COPY.spielplan.when(dayOf(spiel.date), timeOf(spiel.time)),
  ]);
}

/** Open before the team's lock and after it alike, since the clock locks nothing for the league. */
export default async function AdminAufstellungPage({ params }: Props) {
  const found = await findAufstellung(params);
  if (found === null) notFound();

  const { spiel } = found;
  const title = titleOf(found);
  const closed = found.saison_status === "past" ? SERVER_COPY.refusalLine.saison_past : undefined;
  if (closed === undefined && found.marks === null) {
    const day = dayOf(spiel.date);
    return (
      <StatusPage
        scope="area"
        title={title}
        card={{
          tone: "info",
          // A match without marks has no kick-off: undated, its date is open; dated, its hour is, as the club's page says.
          title: day === null ? COPY.spielplan.when(null, null) : SERVER_COPY.saison.spiel.timeOpen(COPY.spielplan.when(day, null)),
          next: { label: COPY.shared.toSpiel, href: ROUTES.adminSpiel.path(spiel.saison_id, spiel.spiel_id) },
        }}
      />
    );
  }
  return (
    <AdminAufstellung
      rules={boxRulesOf(saveAufstellung)}
      team={found.team_id}
      title={title}
      // What befell the match, after the title as every match block draws it.
      {...(spiel.sonderereignis === null
        ? {}
        : { chip: sonderereignisChipOf(spiel.sonderereignis, spiel.team1?.name ?? null, spiel.team2?.name ?? null) })}
      lead={leadOf(found)}
      aufstellung={{ id: found.spiel.spiel_id, version: found.version, formation: found.formation, spieler: found.spieler, last: found.last }}
      spieler={spielerOf(found)}
      words={closed === undefined ? AUFSTELLUNG_WORDS : CLOSED_AUFSTELLUNG_WORDS}
      pastLock={found.marks?.phase === "locked"}
      // A finished season's line-up takes no write again, so it stands read-only, the lock line saying why.
      {...(closed === undefined ? {} : { closed, readOnly: true })}
    />
  );
}
