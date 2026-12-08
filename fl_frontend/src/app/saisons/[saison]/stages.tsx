import { COPY } from "@/core/copy/shared";
import { dayOf } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { EARLY, splitByErgebnis, stagesOf } from "@/features/saisons/stages";
import { sonderereignisChipOf, spielRowOf, whenOf } from "@/features/spiele/blocks";
import { byAnpfiff } from "@/features/spieltage/spieltagLabel";
import { austrittChip } from "@/features/teams/team";
import { CardActRow } from "@/kit/Card";
import { TAB_PARAM } from "@/kit/filterValue";
import { SaisonBody } from "@/kit/SaisonBlock";
import { SpielList } from "@/kit/SpielRow";

import type { Copy } from "@/core/copy";
import type {
  FLLandingSide,
  FLSaisonStagesResponse,
  FLSaisonTeamEntry,
  FLSpielJoined,
  FLSpielplanSpieltag,
  FLStagesSpieltag,
} from "@/core/generated/client/types";
import type { SaisonStage } from "@/features/saisons/stages";
import type { Platz } from "@/kit/Podium";
import type { Stage } from "@/kit/StageLine";
import type { ComponentProps } from "react";

type Card = NonNullable<Stage["card"]>;

type Saison = {
  id: string;
  stages: FLSaisonStagesResponse;
  /** Empty for a season not yet activated, whose draw is withheld. */
  spieltage: readonly FLSpielplanSpieltag[];
  /** Empty as `spieltage` is. */
  teams: readonly FLSaisonTeamEntry[];
  /** Whether its start has passed, until which the first matchday counts down. */
  started: boolean;
};

const platzOf = (side: FLLandingSide | null): Platz =>
  side === null ? null : { name: { record: side.name }, plaque: { record: side.shorthand } };

const sentence = (words: Copy): Omit<Card, "chip"> => ({ body: <SaisonBody state={{ kind: "closed", sentence: words }} /> });

/** A stage holding nothing yet, or nothing at all once the season is over. */
const emptyCard = ({ stages }: Saison, plural: Copy) =>
  sentence(stages.now === null ? COPY.shared.empty.unrecorded(plural) : COPY.shared.empty.none(plural));

/** A paused window says so, since its dates alone would read as open. */
function bewerbungCard(state: SaisonStage["state"], { id, stages: { bewerbung } }: Saison): Omit<Card, "chip"> {
  if (state === "done") return sentence(SERVER_COPY.bewerbung.end.passed);
  switch (bewerbung?.state) {
    case "running":
      return {
        dated: true,
        body: (
          <SaisonBody
            state={{ kind: "window", until: dayOf(bewerbung.end), apply: ROUTES.bewerbung.path(id) }}
            stage
          />
        ),
      };
    case "upcoming":
      return { dated: true, ...sentence(SERVER_COPY.bewerbung.end.opensOn(dayOf(bewerbung.start))) };
    default:
      return sentence(SERVER_COPY.bewerbung.end.closed);
  }
}

function teamsCard(saison: Saison): Omit<Card, "chip"> {
  const { id, teams } = saison;
  if (teams.length === 0) return emptyCard(saison, COPY.page.teams);
  return {
    body: teams
      .toSorted((one, other) => one.name.localeCompare(other.name, "de"))
      .map((team) => (
        <CardActRow
          key={team.id}
          href={ROUTES.team.path(id, team.id)}
          name={{ record: team.name }}
          {...(team.austritt_type === null ? {} : { chip: austrittChip(team.austritt_type) })}
        />
      )),
    links: [{ href: ROUTES.teams.path(id), label: ROUTES.teams.title }],
  };
}

type Opening = Extract<ComponentProps<typeof SaisonBody>["state"], { kind: "countdown" }>["opening"];

/** The matchday's first match as the countdown names it; none while no match has a day. */
function openingOf(spiele: readonly FLSpielJoined[], title: SaisonStage["title"]): Opening {
  const spiel = spiele.toSorted(byAnpfiff)[0];
  if (spiel === undefined || spiel.date === null) return undefined;
  const { team1, team2, sonderereignis } = spiel;
  return {
    when: whenOf(spiel),
    spieltag: title,
    team1: team1 === null ? null : { record: team1.shorthand },
    team2: team2 === null ? null : { record: team2.shorthand },
    ...(sonderereignis === null ? {} : { sonderereignis: sonderereignisChipOf(sonderereignis, team1?.name ?? null, team2?.name ?? null) }),
  };
}

function spieltagBody(
  spieltag: FLStagesSpieltag,
  title: SaisonStage["title"],
  { stages, spieltage, started }: Saison,
): Omit<Card, "chip" | "links"> | undefined {
  const spiele = spieltage.find(({ id }) => id === spieltag.id)?.spiele ?? [];
  if (spiele.length === 0) return undefined;

  if (!started && spieltag.state !== "done" && spieltag === stages.spieltage[0]) {
    const opening = openingOf(spiele, title);
    return {
      ...(opening === undefined ? {} : { dated: true }),
      body: (
        <SaisonBody
          state={{ kind: "countdown", start: stages.starts_at, opening }}
          stage
        />
      ),
    };
  }

  // The rows of a one-day matchday state its day, and those of a longer one only days inside its dates.
  const dated = spieltag.start === spieltag.end && spiele.some(({ date }) => date !== null && date === spieltag.start);
  const { last, next } = splitByErgebnis(spiele);
  return {
    ...(dated ? { dated: true } : {}),
    body:
      spieltag.state === "now" ? (
        <SaisonBody state={{ kind: "running", last: last.map(spielRowOf), next: next.map(spielRowOf) }} />
      ) : (
        <SpielList
          spiele={spiele.toSorted(byAnpfiff).map(spielRowOf)}
          bare
        />
      ),
  };
}

function spieltagCard(spieltag: FLStagesSpieltag, title: SaisonStage["title"], saison: Saison): Omit<Card, "chip"> {
  const { id, stages } = saison;
  const tabelle = { href: ROUTES.tabelle.path(id), label: ROUTES.tabelle.title };
  const kORunde = { href: ROUTES.kORunde.path(id), label: ROUTES.kORunde.title };
  if (stages.podium !== null && spieltag === stages.spieltage.at(-1)) {
    const [first, second, third, fourth] = stages.podium;
    return {
      body: <SaisonBody state={{ kind: "decided", plaetze: [platzOf(first), platzOf(second), platzOf(third), platzOf(fourth)] }} />,
      links: [kORunde, tabelle],
    };
  }

  const card = spieltagBody(spieltag, title, saison) ?? emptyCard(saison, COPY.page.spiele);
  // The Spielplan's tabs name a matchday by its phase and its position.
  const tab = `${spieltag.saison_phase}-${String(spieltag.position)}`;
  return {
    ...card,
    links: [
      { href: `${ROUTES.spielplan.path(id)}?${TAB_PARAM}=${tab}`, label: COPY.page.spielplan },
      spieltag.saison_phase === "gruppenphase" ? tabelle : kORunde,
    ],
  };
}

function cardOf({ id, state, title, spieltag }: SaisonStage, saison: Saison): Omit<Card, "chip"> {
  if (spieltag !== undefined) return spieltagCard(spieltag, title, saison);
  switch (id) {
    case "bewerbung":
      return bewerbungCard(state, saison);
    case "teams":
      return teamsCard(saison);
    case "spielplan":
      return state === "done"
        ? { body: null, links: [{ href: ROUTES.spielplan.path(saison.id), label: COPY.page.spielplan }] }
        : sentence(COPY.shared.empty.noneOne(COPY.page.spielplan));
    case "registrierung":
      return sentence(state === "done" ? SERVER_COPY.registrierung.end.passed : SERVER_COPY.registrierung.linkFromTeam);
    case "gruppenphase":
      return saison.started
        ? emptyCard(saison, COPY.page.spiele)
        : {
            body: (
              <SaisonBody
                state={{ kind: "countdown", start: saison.stages.starts_at }}
                stage
              />
            ),
          };
    default:
      return emptyCard(saison, COPY.page.spiele);
  }
}

/**
 * The season's line and the stage open on load: the one marked now, the last once every stage is done, and between the
 * application window and the start the stage counting down to it.
 */
export function lineOf(saison: Saison): { stages: Stage[]; open: string | undefined } {
  const stages = stagesOf(saison.stages);
  const now = stages.findIndex(({ state }) => state === "now");
  const waits = now > 0 && now < EARLY.length;
  return {
    stages: stages.map((stage) => {
      const { id, state, title, detail, chip } = stage;
      return { id, state, title, detail, card: { ...cardOf(stage, saison), chip } };
    }),
    open: stages.at(waits ? EARLY.length : now)?.id,
  };
}
