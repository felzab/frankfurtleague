import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { AUFSTELLUNG_CHIP } from "@/features/aufstellungen/constants";
import { requireTeamSeats, teamMetadata } from "@/features/roles/personGuards";
import { headedSpielOf } from "@/features/spiele/blocks";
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

/** Grey, since the league's own pass asks the club, which has nothing to do until it does. */
const NOT_ASKED_CHIP: ChipProps = { tone: "neutral", label: SERVER_COPY.overview.notAsked };

/**
 * No club asked about the match as it stands, on one still to come: dated and before its line-up's lock, or with no day
 * or hour; a match played, called off or past its lock has its rows closed, which reads the same.
 */
const notAsked = ({ ansetzung_confirmed, aufstellung, date, time, ergebnis, sonderereignis }: FLTeamPanelSpiel): boolean =>
  ansetzung_confirmed === null &&
  (aufstellung === null ? (date === null || time === null) && ergebnis === null && sonderereignis === null : aufstellung.phase !== "locked");

/**
 * An answer or an overdue line-up goes before the not-asked mark, and a line-up in time after it, since the date is
 * settled first; a lapsed answer comes last, as the club can do nothing about it.
 */
function openOn(spiel: FLTeamPanelSpiel): ChipProps | undefined {
  const { spielbestaetigung, aufstellung } = spiel;
  const { missing } = SERVER_COPY.overview;
  if (UNANSWERED.has(spielbestaetigung)) return owedChip(missing(COPY.spielplan.answer));
  const owed = aufstellung === null || aufstellung.stored ? null : aufstellung.phase;
  if (owed === "overdue") return { ...AUFSTELLUNG_CHIP.overdue, label: COPY.aufstellung.overdueOnCard };
  if (notAsked(spiel)) return NOT_ASKED_CHIP;
  if (owed === "open") return owedChip(missing(SERVER_COPY.saison.spiel.aufstellung));
  return spielbestaetigung === "expired" ? EXPIRED_CHIP : undefined;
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
        const { head, spiel: row } = headedSpielOf(spiel);
        const chip = spiel.sonderereignis === null ? (openOn(spiel) ?? row.chip) : row.chip;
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
