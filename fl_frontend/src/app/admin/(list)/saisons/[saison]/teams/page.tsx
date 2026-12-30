import { notFound } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { FLGruppenNames, FLTeamListState } from "@/core/generated/client/types";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { gruppeOptions, trikotOptions } from "@/features/teams/options";
import { getTeamsAdmin } from "@/features/teams/queries";
import { adminTeamChip, trikotFarbeLabel } from "@/features/teams/team";
import { filterValue } from "@/kit/filterValue";
import { ListPage } from "@/kit/ListPage";
import { ListTable } from "@/kit/ListTable";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { createTeam } from "./createTeam";
import { enterTeam } from "./enterTeam";
import { TeamEntryFields } from "./TeamEntryFields";
import { TeamFields } from "./TeamFields";

import type { FLTeamsAdminListResponse, FLTeamsAdminRow } from "@/core/generated/client/types";
import type { Filter } from "@/kit/Filters";
import type { ListCreate } from "@/kit/ListPage";
import type { TableHead, TableRow } from "@/kit/Table";
import type { Metadata } from "next";

type Props = PageProps<"/admin/saisons/[saison]/teams">;

const WORDS = ADMIN_COPY.team;
const TEAM = COPY.shared.facts.team;

/** What a read takes as a filter's options, its enum's values: the read's own answer says which of them the list offers. */
const taken = <Value extends string>(allowed: Readonly<Record<string, Value>>) => Object.values(allowed).map((id) => ({ id }));

/** What the address asks of the list, read off the values the read takes, so a hand-typed one narrows nothing. */
async function queryOf(searchParams: Props["searchParams"]) {
  const { state, gruppe } = await searchParams;
  return { state: filterValue(state, taken(FLTeamListState)), gruppe: filterValue(gruppe, taken(FLGruppenNames)) };
}

async function read({ params, searchParams }: Pick<Props, "params" | "searchParams">): Promise<FLTeamsAdminListResponse | null> {
  const [{ saison }, { state, gruppe }] = await Promise.all([params, queryOf(searchParams)]);
  return getTeamsAdmin(saison, state, gruppe);
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { saison } = await params;
  return metadataFor(read({ params, searchParams }), () => pageMetadata(ROUTES.adminTeams, ROUTES.adminTeams.path(saison)));
}

function rowOf(saison: string, team: FLTeamsAdminRow): TableRow {
  return {
    id: team.id,
    name: { record: team.name },
    plaque: { record: team.shorthand },
    href: ROUTES.adminTeam.path(saison, team.id),
    // Every row of a season holds a group, so a club without one is not entered.
    chip:
      team.inactive_since === null && team.gruppe === null
        ? { tone: "neutral", label: WORDS.outside }
        : adminTeamChip(team.inactive_since, team.austritt_type),
    muted: team.inactive_since !== null || team.austritt_type !== null,
    cells: {
      gruppe: team.gruppe === null ? COPY.shared.noValue : COPY.shared.saisonPages.gruppe(team.gruppe),
      trikotFarbe: team.trikot_farbe === null ? COPY.shared.noValue : trikotFarbeLabel(team.trikot_farbe),
    },
  };
}

const HEAD: TableHead = {
  nameLabel: TEAM,
  state: { label: COPY.shared.facts.state },
  columns: [
    { key: "gruppe", label: COPY.team.gruppe, narrow: true, width: "word" },
    { key: "trikotFarbe", label: COPY.team.trikotFarbe, hideOnPhone: true, width: "word" },
  ],
};

function filtersOf(entry: FLTeamsAdminListResponse["entry"], state: FLTeamListState | null, gruppe: FLGruppenNames | null): Filter[] {
  return [
    {
      name: "gruppe",
      label: COPY.team.gruppe,
      all: SERVER_COPY.saison.filter.all,
      options: entry.gruppen.map((offer) => ({ id: offer.gruppe, label: COPY.shared.saisonPages.gruppe(offer.gruppe) })),
      value: gruppe,
    },
    {
      name: "state",
      label: COPY.shared.facts.state,
      all: ADMIN_COPY.team.ofSaison,
      options: [
        { id: FLTeamListState.active, label: COPY.shared.state.active },
        { id: FLTeamListState.departed, label: ADMIN_COPY.departed },
        { id: FLTeamListState.outside, label: WORDS.outside },
        { id: FLTeamListState.retired, label: COPY.shared.retired },
      ],
      value: state,
    },
  ];
}

function createOf(entry: FLTeamsAdminListResponse["entry"], saison: string): ListCreate & { more: ListCreate[] } {
  return {
    title: COPY.shared.withObject(TEAM, "enter"),
    act: { verb: "enter", object: TEAM },
    run: enterTeam,
    rules: boxRulesOf(enterTeam),
    carry: { saison_id: saison },
    children: (
      <TeamEntryFields
        saison={saison}
        teams={entry.teams.map((team) => ({ id: team.id, label: { record: team.name } }))}
        gruppen={gruppeOptions(entry.gruppen, null)}
        colours={trikotOptions(entry.taken)}
      />
    ),
    locked: entry.closed ? ADMIN_COPY.onlyPlanned : entry.teams.length === 0 ? WORDS.allEntered : undefined,
    more: [
      {
        title: COPY.shared.withObject(TEAM, "create"),
        act: { verb: "create", object: TEAM },
        run: createTeam,
        rules: boxRulesOf(createTeam),
        // No group filter beside it, which would hide a school that has no group.
        leadsTo: `${ROUTES.adminTeams.path(saison)}?state=${FLTeamListState.outside}`,
        children: <TeamFields />,
      },
    ],
  };
}

/** The states „Stillgelegt“ and „Nicht eingetragen“ are the one way to a club the season holds no row of. */
export default async function AdminTeamsPage({ params, searchParams }: Props) {
  const list = await read({ params, searchParams });
  if (list === null) notFound();
  const [{ saison }, { state, gruppe }] = await Promise.all([params, queryOf(searchParams)]);
  const { teams, entry, kontakt_emails: emails } = list;
  const plural = ROUTES.adminTeams.title;
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminTeams" } }}
      search={{ label: WORDS.search }}
      filters={filtersOf(entry, state, gruppe)}
      copy={emails.length === 0 ? null : { label: WORDS.copyEmails, text: emails.join(", "), done: WORDS.emailsCopied }}
      create={createOf(entry, saison)}>
      <ListTable
        table={{
          ...HEAD,
          label: plural,
          rows: teams.map((team) => rowOf(saison, team)),
          empty: state === null && gruppe === null ? { kind: "none", plural, glyph: "teams" } : { kind: "filter", plural },
        }}
      />
    </ListPage>
  );
}
