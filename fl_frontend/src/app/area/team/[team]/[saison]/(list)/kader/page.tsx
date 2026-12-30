import { boxRulesOf } from "@/core/action";
import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { requireTeamSeats, teamMetadata } from "@/features/roles/personGuards";
import { getKader } from "@/features/spieler/queries";
import { ListPage } from "@/kit/ListPage";
import { pageMetadata } from "@/shared/utils/metadata";

import { saveKaderRow } from "./kaderRowActs";
import { KaderTable } from "./KaderTable";

import type { TeamSeat } from "@/features/roles/personGuards";
import type { TableHead } from "@/kit/Table";
import type { Metadata } from "next";

type Props = PageProps<"/area/team/[team]/[saison]/kader">;

const WORDS = COPY.kader;

const address = ({ team, saison }: { team: string; saison: string }) => ROUTES.teamKader.path(team, saison);

const kaderOf = (seat: TeamSeat) => getKader(seat.team_id, seat.saison_id);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return teamMetadata(params, address, kaderOf, async () => pageMetadata(ROUTES.teamKader, address(await params)));
}

const HEAD: TableHead = {
  nameLabel: COPY.shared.name,
  state: { label: COPY.shared.facts.state },
  columns: [
    { key: "nummer", label: SERVER_COPY.saison.column.nummer, figures: true, narrow: true, onLine: "labelled", width: "count" },
    { key: "position", label: WORDS.position, hideOnPhone: true, onLine: "value", width: "word" },
    { key: "stufe", label: WORDS.stufe, hideOnPhone: true, onLine: "value", width: "code" },
  ],
};

/** No create, since every player enters through the team's registration link. */
export default async function KaderPage({ params }: Props) {
  const [seat] = await requireTeamSeats(params, address);
  const kader = await kaderOf(seat);
  return (
    <ListPage
      head={{ scope: "area", title: { route: "teamKader" } }}
      count={AREA_COPY.team.kaderCount(kader.kader_room.size, kader.kader_room.cap)}
      search={{ label: WORDS.search }}>
      <KaderTable
        head={HEAD}
        read={kader}
        team={seat.team_id}
        saison={seat.saison_id}
        rules={boxRulesOf(saveKaderRow)}
      />
    </ListPage>
  );
}
