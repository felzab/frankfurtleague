import { notFound } from "next/navigation";

import { COPY } from "@/core/copy/shared";
import { dayOf, formatErgebnis, formatNumber, formatOrdinal } from "@/core/format";
import { buildMapsSearchUrl } from "@/core/maps";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { calendarAddress } from "@/features/calendar/address";
import { PictureView } from "@/features/reports/PictureView";
import { getTeamPage } from "@/features/saisons/queries";
import { arePeopleDeleted, isDecidedSaison, listedSaisonOf } from "@/features/saisons/resolvers";
import { headedSpielOf, outcomeFor } from "@/features/spiele/blocks";
import { publicPupilHead, publicPupilRow, spielerName } from "@/features/spieler/spielerName";
import { austrittChip } from "@/features/teams/team";
import { CalendarMenu } from "@/kit/CalendarMenu";
import { ReadFolds } from "@/kit/ReadFolds";
import { ReadPage } from "@/kit/ReadPage";
import { TeamProfileHead } from "@/kit/TeamProfileHead";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";
import { objectIdParamOf } from "@/shared/utils/routeParams";

import type { FLTeamPageResponse } from "@/core/generated/client/types";
import type { EmptyStateProps } from "@/kit/EmptyState";
import type { ReadRecord } from "@/kit/ReadPage";
import type { StatTile } from "@/kit/StatTiles";
import type { Metadata } from "next";

type Props = PageProps<"/saisons/[saison]/teams/[team]">;

const kaderEmpty = (kind: "none" | "unrecorded" | "deleted"): EmptyStateProps => ({
  kind,
  plural: COPY.page.teamKader,
  one: true,
  glyph: "teams",
});

/** The club the address names, or `null` for a malformed id, a season the public may not read, or no such club in it. */
async function findPage(params: Props["params"]): Promise<FLTeamPageResponse | null> {
  const team = await objectIdParamOf(params, "team");
  const saison = await listedSaisonOf(params);
  return team === null || saison === null ? null : getTeamPage(saison, team);
}

async function readPage(params: Props["params"]): Promise<FLTeamPageResponse> {
  const page = await findPage(params);
  if (page === null) notFound();
  return page;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { saison } = await params;
  return metadataFor(findPage(params), ({ team }) =>
    pageMetadata(ROUTES.team, ROUTES.team.path(saison, team.id), {
      title: { record: team.name },
      description: SERVER_COPY.description.team(team.name, saison),
    }),
  );
}

export default async function TeamPage({ params }: Props) {
  return (
    <ReadPage
      scope="saison"
      {...await readRecord(params)}
    />
  );
}

function tilesOf({ team, standing }: FLTeamPageResponse): readonly [StatTile, StatTile, StatTile, StatTile] {
  const words = SERVER_COPY.saison.team;
  const gruppe = SERVER_COPY.saison.gruppe(team.gruppe);
  if (standing === null)
    return [
      { label: words.platz, value: COPY.shared.noValue, line: gruppe },
      { label: COPY.shared.punkte, value: COPY.shared.noValue },
      { label: COPY.page.spiele, value: COPY.shared.noValue },
      { label: COPY.shared.tore, value: COPY.shared.noValue },
    ];
  const { statistik } = standing;
  // `unentschieden` leaves out a match a shoot-out decided, which counts as drawn here.
  const drawn = statistik.unentschieden + statistik.siege_elfmeterschiessen + statistik.niederlagen_elfmeterschiessen;
  return [
    { label: words.platz, value: standing.platz === null ? COPY.shared.noValue : { record: formatOrdinal(standing.platz) }, line: gruppe },
    { label: COPY.shared.punkte, value: { record: formatNumber(statistik.punkte) } },
    {
      label: COPY.page.spiele,
      value: { record: formatNumber(statistik.count_played_spiele) },
      line: { counts: [statistik.siege, drawn, statistik.niederlagen] },
    },
    {
      label: COPY.shared.tore,
      value: { record: formatErgebnis({ team1: statistik.tore_scored, team2: statistik.tore_conceded }) },
      line: words.differenz(statistik.tore_scored - statistik.tore_conceded),
    },
  ];
}

async function readRecord(params: Props["params"]): Promise<ReadRecord> {
  const page = await readPage(params);
  const { team, spiele } = page;
  const { column } = SERVER_COPY.saison;
  const { saison } = await params;
  // A finished season's club takes nothing more, so what it lacks was never recorded rather than still to come.
  const isPast = await isDecidedSaison(saison);
  const empty = isPast ? "unrecorded" : "none";
  // From the day on whatever is still served: a pupil who plays on keeps their row of this season's squad.
  const isDeleted = await arePeopleDeleted(saison);
  const kader = isDeleted ? [] : page.kader;
  const emptyKader = kaderEmpty(isDeleted ? "deleted" : empty);
  const { addressLine, streetWithHouseNumber } = COPY.shared.address;
  const address = addressLine(streetWithHouseNumber(team.address.street, team.address.house_number), team.address.postcode, team.address.city);
  return {
    title: { record: team.name },
    ...(team.austritt === null ? {} : { chip: austrittChip(team.austritt.type) }),
    team: {
      head: (
        <TeamProfileHead
          logo={
            <PictureView
              kind="team"
              id={team.logo_id}
              name={{ record: team.name }}
            />
          }
          plaque={{ record: team.shorthand }}
          name={{ record: team.name }}
          website={team.website_url?.startsWith("https://") === true ? (team.website_url as `https://${string}`) : null}
          school={{ record: team.full_name }}
          address={address}
          map={buildMapsSearchUrl(address)}
          description={{ record: team.description }}
        />
      ),
      austritt:
        team.austritt === null
          ? null
          : {
              title: COPY.shared.austrittOn(COPY.shared.austritt[team.austritt.type].label, dayOf(team.austritt.date)),
              text: { record: team.austritt.reason },
            },
    },
    groups: [
      { kind: "tiles", tiles: { layout: "four", items: tilesOf(page) } },
      {
        title: COPY.page.spiele,
        // A finished season's calendar can bring nothing new.
        ...(isPast
          ? {}
          : {
              end: <CalendarMenu address={calendarAddress(saison, team.id)} />,
            }),
        kind: "timeline",
        label: COPY.page.spiele,
        items: spiele.map((spiel) => {
          const headed = headedSpielOf(spiel);
          return { title: headed.head, spiel: headed.spiel, outcome: outcomeFor(spiel, team.id) };
        }),
        empty: { kind: empty, plural: COPY.page.spiele, glyph: "spielplan" },
      },
      {
        // Unfolded while the squad is empty, under the title its card's head gives it otherwise.
        ...(kader.length === 0 ? { title: COPY.page.teamKader } : {}),
        kind: "folds",
        folds:
          kader.length === 0 ? null : (
            <ReadFolds
              cards={[
                {
                  title: COPY.page.teamKader,
                  count: kader.length,
                  table: {
                    label: COPY.page.teamKader,
                    ...publicPupilHead(column.nummer),
                    rows: kader.map((spieler, index) => ({
                      id: String(index),
                      ...publicPupilRow(spieler),
                      picture: (
                        <PictureView
                          kind="spieler"
                          id={spieler.photo_id}
                          name={spielerName(spieler)}
                        />
                      ),
                    })),
                    empty: emptyKader,
                  },
                },
              ]}
            />
          ),
        empty: emptyKader,
      },
    ],
  };
}
