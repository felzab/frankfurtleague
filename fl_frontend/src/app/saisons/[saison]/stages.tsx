import { COPY } from "@/core/copy/shared";
import { dayOf } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { countdownOf, EARLY, splitByErgebnis, stagesOf } from "@/features/saisons/stages";
import { spielRowOf } from "@/features/spiele/blocks";
import { byAnpfiff, spieltagTab } from "@/features/spieltage/spieltagLabel";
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
  FLSpielplanSpieltag,
  FLStagesSpieltag,
} from "@/core/generated/client/types";
import type { SaisonStage } from "@/features/saisons/stages";
import type { Platz } from "@/kit/Podium";
import type { Stage } from "@/kit/StageLine";

type Card = Stage["card"];

type Saison = {
  id: string;
  stages: FLSaisonStagesResponse;
  /** Empty for a season not yet activated, whose draw is withheld. */
  spieltage: readonly FLSpielplanSpieltag[];
  /** `null` for a season not yet activated, whose clubs are withheld. */
  teams: readonly FLSaisonTeamEntry[] | null;
  /** The countdown's instant has passed: the opening match's kick-off where it is timed, else the season's start. */
  underway: boolean;
};

const platzOf = (side: FLLandingSide | null): Platz =>
  side === null ? null : { name: { record: side.name }, plaque: { record: side.shorthand } };

const sentence = (words: Copy): Card => ({
  body: (
    <SaisonBody
      state={{ kind: "closed", sentence: words }}
      stage
    />
  ),
});

const STAGE = SERVER_COPY.saison.stage;

/** A paused window says so, since its dates alone would read as open. */
function bewerbungCard(state: SaisonStage["state"], { id, stages: { bewerbung } }: Saison): Card {
  if (state === "done") return sentence(STAGE.bewerbungClosed);
  switch (bewerbung?.state) {
    case "running":
      return {
        body: (
          <SaisonBody
            state={{ kind: "window", apply: ROUTES.bewerbung.path(id) }}
            stage
          />
        ),
      };
    case "upcoming":
      return sentence(STAGE.bewerbungOpensOn(dayOf(bewerbung.start)));
    default:
      return sentence(STAGE.bewerbungClosed);
  }
}

function teamsCard({ id, teams }: Saison): Card {
  if (teams === null) return sentence(STAGE.teamsWithSpielplan);
  if (teams.length === 0) return sentence(COPY.shared.empty.none(COPY.page.teams));
  return {
    body: teams
      .toSorted((one, other) => one.name.localeCompare(other.name, "de"))
      .map((team) => (
        <CardActRow
          key={team.id}
          href={ROUTES.team.path(id, team.id)}
          name={{ record: team.name }}
          plaque={{ record: team.shorthand }}
          {...(team.austritt_type === null ? {} : { chip: austrittChip(team.austritt_type) })}
        />
      )),
    links: [{ href: ROUTES.teams.path(id), label: ROUTES.teams.title }],
  };
}

/** The countdown to the season's first kick-off, from the opening match the stages read serves. */
const countdownCard = ({ stages }: Saison): Card => ({
  body: (
    <SaisonBody
      state={countdownOf(stages.starts_at, stages.opening_spiel)}
      stage
    />
  ),
});

function spieltagBody(spieltag: FLStagesSpieltag, saison: Saison): Omit<Card, "links"> | undefined {
  const { stages, spieltage, underway } = saison;
  const spiele = spieltage.find(({ id }) => id === spieltag.id)?.spiele ?? [];
  if (spiele.length === 0) return undefined;
  if (!underway && spieltag.state !== "done" && spieltag === stages.spieltage[0]) return countdownCard(saison);

  const { last, next } = splitByErgebnis(spiele);
  return {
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

function spieltagCard(spieltag: FLStagesSpieltag, saison: Saison): Card {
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

  const card = spieltagBody(spieltag, saison) ?? sentence(COPY.shared.empty.none(COPY.page.spiele));
  return {
    ...card,
    links: [
      { href: `${ROUTES.spielplan.path(id)}?${TAB_PARAM}=${spieltagTab(spieltag)}`, label: COPY.page.spielplan },
      spieltag.saison_phase === "gruppenphase" ? tabelle : kORunde,
    ],
  };
}

function cardOf({ id, state, spieltag }: SaisonStage, saison: Saison): Card {
  if (spieltag !== undefined) return spieltagCard(spieltag, saison);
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
      if (state === "coming") return sentence(STAGE.registrierungOpens);
      // A team's link takes late players until the season ends.
      return sentence(saison.stages.now === null ? STAGE.registrierungClosed : SERVER_COPY.registrierung.linkFromTeam);
    case "gruppenphase":
      return saison.underway ? sentence(COPY.shared.empty.none(COPY.page.spiele)) : countdownCard(saison);
    default:
      return sentence(COPY.shared.empty.none(COPY.page.spiele));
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
      const { id, state, title, detail, status } = stage;
      return { id, state, title, detail, status, card: cardOf(stage, saison) };
    }),
    open: stages.at(waits ? EARLY.length : now)?.id,
  };
}
