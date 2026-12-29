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

async function readOrNotFound(props: Pick<Props, "params" | "searchParams">): Promise<FLTeamsAdminListResponse> {
  const found = await read(props);
  if (found === null) notFound();
  return found;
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

/** The states „Stillgelegt“ and „Nicht eingetragen“ are the one way to a club the season holds no row of. */
export default function AdminTeamsPage({ params, searchParams }: Props) {
  const list = readOrNotFound({ params, searchParams });
  return (
    <ListPage
      head={{ scope: "area", title: { route: "adminTeams" } }}
      filters={readFilters(list, searchParams)}
      copy={list.then(({ kontakt_emails: emails }) =>
        emails.length === 0 ? null : { label: WORDS.copyEmails, text: emails.join(", "), done: WORDS.emailsCopied },
      )}
      create={readCreate(list, params)}
      list={{
        kind: "table",
        search: { label: WORDS.search },
        head: HEAD,
        content: readTeams(list, params, searchParams),
      }}
    />
  );
}

async function readFilters(list: Promise<FLTeamsAdminListResponse>, searchParams: Props["searchParams"]): Promise<Filter[]> {
  const [{ entry }, { state, gruppe }] = await Promise.all([list, queryOf(searchParams)]);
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

async function readCreate(list: Promise<FLTeamsAdminListResponse>, params: Props["params"]): Promise<ListCreate & { more: ListCreate[] }> {
  const [{ entry }, { saison }] = await Promise.all([list, params]);
  const locked = entry.closed ? ADMIN_COPY.onlyPlanned : entry.teams.length === 0 ? WORDS.allEntered : undefined;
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
    ...(locked === undefined ? {} : { locked }),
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

async function readTeams(list: Promise<FLTeamsAdminListResponse>, params: Props["params"], searchParams: Props["searchParams"]) {
  const [{ teams }, { saison }, { state, gruppe }] = await Promise.all([list, params, queryOf(searchParams)]);
  const plural = ROUTES.adminTeams.title;
  return {
    table: {
      label: plural,
      rows: teams.map((team) => rowOf(saison, team)),
      empty: state === null && gruppe === null ? ({ kind: "none", plural, glyph: "teams" } as const) : ({ kind: "filter", plural } as const),
    },
  };
}
