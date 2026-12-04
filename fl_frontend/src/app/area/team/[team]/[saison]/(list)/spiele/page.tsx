import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { AUFSTELLUNG_CHIP } from "@/features/aufstellungen/constants";
import { requireTeamSeats, teamMetadata } from "@/features/roles/personGuards";
import { headedMatchOf } from "@/features/spiele/blocks";
import { getTeamSpiele } from "@/features/spiele/queries";
import { EmptyBox } from "@/kit/EmptyState";
import { ListPage } from "@/kit/ListPage";
import { SpielCards } from "@/kit/SpielCards";
import { EXPIRED_CHIP, owedChip } from "@/kit/stateChips";
import { pageMetadata } from "@/shared/utils/metadata";

import type { FLTeamPanelSpiel } from "@/core/generated/client/types";
import type { TeamSeat } from "@/features/roles/personGuards";
import type { ChipProps } from "@/kit/Chip";
import type { Metadata } from "next";

type Props = PageProps<"/area/team/[team]/[saison]/spiele">;

const address = ({ team, saison }: { team: string; saison: string }) => ROUTES.teamSpiele.path(team, saison);

const spieleOf = (seat: TeamSeat) => getTeamSpiele(seat.team_id, seat.saison_id);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return teamMetadata(params, address, spieleOf, async () => pageMetadata(ROUTES.teamSpiele, address(await params)));
}

const UNANSWERED: ReadonlySet<FLTeamPanelSpiel["spielbestaetigung"]> = new Set(["valid", "vorschlag"]);

/** A match with no chip needs nothing from the club, so a stored or locked line-up carries none. */
function openOn({ spielbestaetigung, aufstellung }: FLTeamPanelSpiel): ChipProps | undefined {
  const { missing } = SERVER_COPY.overview;
  if (UNANSWERED.has(spielbestaetigung)) return owedChip(missing(COPY.spielplan.answer));
  if (spielbestaetigung === "expired") return EXPIRED_CHIP;
  if (aufstellung === null || aufstellung.stored) return undefined;
  if (aufstellung.phase === "open") return owedChip(missing(SERVER_COPY.season.spiel.aufstellung));
  if (aufstellung.phase === "overdue") return { ...AUFSTELLUNG_CHIP.overdue, label: COPY.aufstellung.overdueOnCard };
  return undefined;
}

async function readSpiele(params: Props["params"]) {
  const [seat] = await requireTeamSeats(params, address);
  const { spiele } = await spieleOf(seat);
  if (spiele.length === 0) {
    return (
      <EmptyBox
        kind="none"
        plural={COPY.page.spiele}
        glyph="spielplan"
      />
    );
  }
  return (
    <SpielCards
      groups={spiele.map((spiel) => {
        const { head, spiel: row } = headedMatchOf(spiel);
        const chip = row.chip ?? openOn(spiel);
        return {
          head,
          spiel: {
            ...row,
            href: ROUTES.teamAufstellung.path(seat.team_id, seat.saison_id, spiel.id),
            ...(chip === undefined ? {} : { chip }),
          },
        };
      })}
    />
  );
}

export default function TeamSpielePage({ params }: Props) {
  return (
    <ListPage
      head={{ scope: "area", title: { route: "teamSpiele" } }}
      list={{ kind: "drawn", content: readSpiele(params) }}
    />
  );
}
