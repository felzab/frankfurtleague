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

async function readKader(params: Props["params"]) {
  const [seat] = await requireTeamSeats(params, address);
  return { seat, kader: await kaderOf(seat) };
}

async function drawn(read: ReturnType<typeof readKader>) {
  const { seat, kader } = await read;
  return {
    drawn: (
      <KaderTable
        head={HEAD}
        read={kader}
        team={seat.team_id}
        saison={seat.saison_id}
        rules={boxRulesOf(saveKaderRow)}
      />
    ),
  };
}

/** No create, since every player enters through the team's registration link. */
export default function KaderPage({ params }: Props) {
  // One read for the count and the rows, so a missing seat is turned away once.
  const read = readKader(params);
  return (
    <ListPage
      head={{ scope: "area", title: { route: "teamKader" } }}
      count={read.then(({ kader: { kader_room } }) => AREA_COPY.team.kaderCount(kader_room.size, kader_room.cap))}
      list={{ kind: "table", search: { label: WORDS.search }, head: HEAD, content: drawn(read) }}
    />
  );
}
