import { ROUTES } from "@/core/routes";
import { requireTeamSeats, teamMetadata } from "@/features/roles/personGuards";
import { getTeamOverview } from "@/features/teams/queries";
import { PictureBox } from "@/kit/PictureBox";
import { ReadPage } from "@/kit/ReadPage";
import { pageMetadata } from "@/shared/utils/metadata";

import { removeLogo, uploadLogo } from "./logoActs";

import type { TeamSeat } from "@/features/roles/personGuards";
import type { ReadRecord } from "@/kit/ReadPage";
import type { Metadata } from "next";

type Props = PageProps<"/area/team/[team]/[saison]/logo">;

const address = ({ team, saison }: { team: string; saison: string }) => ROUTES.teamLogo.path(team, saison);

const overviewOf = (seat: TeamSeat) => getTeamOverview(seat.team_id, seat.saison_id);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return teamMetadata(params, address, overviewOf, async () => pageMetadata(ROUTES.teamLogo, address(await params)));
}

async function readLogo(params: Props["params"]): Promise<ReadRecord> {
  const [seat] = await requireTeamSeats(params, address);
  const { logo_id } = await overviewOf(seat);
  return {
    title: { route: "teamLogo" },
    groups: [
      {
        kind: "drawn",
        content: (
          <PictureBox
            kind="team"
            picture={logo_id}
            upload={uploadLogo}
            remove={removeLogo}
            carry={{ team_id: seat.team_id, saison_id: seat.saison_id }}
          />
        ),
      },
    ],
  };
}

export default async function LogoPage({ params }: Props) {
  return (
    <ReadPage
      scope="area"
      {...await readLogo(params)}
    />
  );
}
