import { notFound } from "next/navigation";

import { COPY } from "@/core/copy/shared";
import { dayOf, formatDateWithWeekday, formatErgebnis, formatOrdinal, formatTime, formatYear, timeOf } from "@/core/format";
import { buildMapsSearchUrl } from "@/core/maps";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { LINE_NAMES, linesOf, STARTERS_MAX } from "@/features/aufstellungen/constants";
import { SpielPictures, viewedPicture } from "@/features/reports/PictureView";
import { getSpielPage } from "@/features/saisons/queries";
import { isPastPublicSaison, listedSaisonOf } from "@/features/saisons/resolvers";
import { headOf, schiedsrichterOf, sidesOf, sonderereignisCalloutOf, spieltagOf } from "@/features/spiele/blocks";
import { byMinute, creditedSide, isForfeit } from "@/features/spiele/ergebnis";
import { rolleMarkOf, shirtNumber, spielerName } from "@/features/spieler/spielerName";
import { Pitch, ReadMark, ReadMarkRow } from "@/kit/Pitch";
import { ReadFolds } from "@/kit/ReadFolds";
import { ReadPage } from "@/kit/ReadPage";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";
import { objectIdParamOf } from "@/shared/utils/routeParams";

import type { Words } from "@/core/copy";
import type { CalendarDay } from "@/core/format";
import type {
  FLAufstellungEntryPublic,
  FLAufstellungPublic,
  FLSonderereignis,
  FLSpielberichtCardPublic,
  FLSpielberichtScorerPublic,
  FLSpielJoined,
  FLSpielPageResponse,
} from "@/core/generated/client/types";
import type { PitchLines, ReadFace } from "@/kit/Pitch";
import type { FoldedCard } from "@/kit/ReadFolds";
import type { ReadRecord } from "@/kit/ReadPage";
import type { StatTile } from "@/kit/StatTiles";
import type { Checkpoint } from "@/kit/Timeline";
import type { Metadata } from "next";

type Props = PageProps<"/saisons/[saison]/spiele/[spiel]">;

/** The match the address names, or `null` for a malformed id, a season the public may not read, or no such match. */
async function findPage(params: Props["params"]): Promise<FLSpielPageResponse | null> {
  const spiel = await objectIdParamOf(params, "spiel");
  const saison = await listedSaisonOf(params);
  return spiel === null || saison === null ? null : getSpielPage(saison, spiel);
}

async function readPage(params: Props["params"]): Promise<FLSpielPageResponse> {
  const page = await findPage(params);
  if (page === null) notFound();
  return page;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(findPage(params), ({ spiel }) => {
    const { team1, team2 } = sidesOf(spiel);
    return pageMetadata(ROUTES.spiel, ROUTES.spiel.path(spiel.saison_id, spiel.id), {
      title: ROUTES.spiel.title(team1.name, team2.name),
      description: SERVER_COPY.description.spiel(team1.name, team2.name, spiel.saison_id),
    });
  });
}

/** Opened from a match card, the pop-up shows in this page's place, so the page serves a direct load and a reload. */
export default function SpielPage({ params }: Props) {
  return (
    <ReadPage
      scope="saison"
      record={readRecord(params)}
    />
  );
}

async function readRecord(params: Props["params"]): Promise<ReadRecord> {
  const page = await readPage(params);
  const { spiel, standings, aufstellungen, bericht, photo_ids: photos } = page;
  const { team1, team2 } = sidesOf(spiel);
  const words = SERVER_COPY.saison.spiel;
  // The goals and cards as official: null until the report is adopted and where none is stored, so a result
  // awaiting its report never reads as nobody having scored, which an adopted report's empty lists say.
  const official = bericht?.scorers == null || bericht.cards === null ? null : { tore: bericht.scorers, cards: bericht.cards };
  const events = official === null ? [] : eventsOf(spiel, official.tore, official.cards);
  const aufstellungHeld = [aufstellungen.team1, aufstellungen.team2].some((aufstellung) => (aufstellung?.spieler.length ?? 0) > 0);
  // A finished season's match takes nothing more, so what it lacks was never recorded rather than still to come.
  const empty: Empty = (await isPastPublicSaison(spiel.saison_id)) ? "unrecorded" : "none";
  return {
    title: { route: "spiel", team1: team1.name, team2: team2.name },
    spiel: { head: headOf(spiel, page, standings), sonderereignis: sonderereignisCalloutOf(spiel) },
    groups: [
      { kind: "tiles", tiles: { layout: "five", items: tilesOf(spiel, page) } },
      ...(drawn(spiel.sonderereignis, aufstellungHeld)
        ? [
            {
              title: words.aufstellung,
              kind: "folds" as const,
              // Unfolded while neither side holds one: both folds would open on nothing but the sentence.
              folds: aufstellungHeld ? (
                <ReadFolds
                  cards={[aufstellungOf(team1.name, aufstellungen.team1, empty), aufstellungOf(team2.name, aufstellungen.team2, empty)]}
                />
              ) : null,
              empty: { kind: empty, plural: words.aufstellung },
            },
          ]
        : []),
      // A forfeit's section stands only where the read serves an event, as a no-show's adopted report's cards, since a
      // declared loss has no report to adopt and its goals and cards would read as still to come for good.
      ...((!isForfeit(spiel.sonderereignis) && drawn(spiel.sonderereignis, false)) || events.length > 0
        ? [
            {
              title: words.toreAndCards,
              kind: "timeline" as const,
              label: words.toreAndCards,
              items: events,
              empty: { kind: empty, plural: official === null ? words.officialToreAndCards : words.toreAndCards },
            },
          ]
        : []),
      ...(photos.length > 0 ? [{ title: COPY.shared.photos, kind: "drawn" as const, content: <SpielPictures ids={photos} /> }] : []),
    ],
  };
}

/**
 * A match called off or not turned up to was never played, so it holds no line-up, while an annulled one may have been,
 * so it keeps a section that `holds` something; an abandoned one and one the league declared lost were played.
 */
function drawn(sonderereignis: FLSonderereignis | null, holds: boolean): boolean {
  switch (sonderereignis) {
    case null:
    case "abgebrochen":
    case "spielverlust_team1":
    case "spielverlust_team2":
      return true;
    case "annulliert":
      return holds;
    case "ausgefallen":
    case "nichtantreten_team1":
    case "nichtantreten_team2":
      return false;
  }
}

function tilesOf(spiel: FLSpielJoined, page: FLSpielPageResponse): readonly [StatTile, StatTile, StatTile, StatTile, StatTile] {
  const { fact } = COPY.spielplan;
  const inGruppenphase = spiel.saison_phase === "gruppenphase";
  return [
    inGruppenphase
      ? { label: fact.spieltag, value: { record: formatOrdinal(page.spieltag_position) }, line: COPY.shared.phase.gruppenphase }
      : { label: fact.spieltag, value: spieltagOf(spiel, page), words: true },
    dateTileOf(spiel.date === null ? null : dayOf(spiel.date)),
    { label: fact.time, value: spiel.time === null ? COPY.shared.noValue : { record: formatTime(timeOf(spiel.time)) } },
    { label: fact.schiedsrichter, value: schiedsrichterOf(spiel), words: true },
    spiel.spielort === null
      ? { label: fact.spielort, value: COPY.shared.noValue, words: true }
      : { label: fact.spielort, value: { record: spiel.spielort.name }, words: true, href: buildMapsSearchUrl(spiel.spielort.maps_query) },
  ];
}

/** The year stands under the day, so that the tile is no wider than a fifth of the column. */
function dateTileOf(day: CalendarDay | null): StatTile {
  const { date } = COPY.spielplan.fact;
  return day === null
    ? { label: date, value: COPY.shared.noValue }
    : { label: date, value: { record: formatDateWithWeekday(day) }, line: { record: formatYear(day) } };
}

/** How an empty list of the match reads: still to come, or never recorded once its season is over. */
type Empty = "none" | "unrecorded";

/**
 * A pupil's mark: the photo, opening in the viewer with its „Melden“, or the shirt number over the published name; the
 * grey figure over „anonym“ for an entry naming nobody, which carries nothing that would say who it is.
 */
function faceOf(entry: FLAufstellungEntryPublic): ReadFace {
  const name = spielerName(entry);
  if (entry.first_name === null) return { kind: "nameless", name };
  const mark = rolleMarkOf(entry.rolle);
  return {
    kind: "pupil",
    nummer: shirtNumber(entry.nummer),
    name,
    spoken: name,
    ...(entry.photo_id === null ? {} : { photo: viewedPicture("spieler", entry.photo_id, name) }),
    ...(mark === undefined ? {} : { mark }),
  };
}

const rowOf = (entries: readonly FLAufstellungEntryPublic[]) => <ReadMarkRow faces={entries.map(faceOf)} />;

/** The starters on the formation's pitch, each on the spot the write holds them to, a spot nobody started on left empty. */
function pitchOf(lines: PitchLines, starters: readonly FLAufstellungEntryPublic[]) {
  const spots = Array.from({ length: STARTERS_MAX }, (_, slot) => {
    const entry = starters.find((one) => one.slot === slot);
    return entry === undefined ? null : (
      <ReadMark
        ground="pitch"
        face={faceOf(entry)}
      />
    );
  });
  return (
    <Pitch
      lines={lines}
      lineNames={LINE_NAMES}
      spots={spots}
      readOnly
    />
  );
}

/**
 * A side's card: its starters on the formation's pitch, or in a row where it chose none, over its bench's row; the
 * sentence where it named nobody.
 */
function aufstellungOf(title: Words, aufstellung: FLAufstellungPublic | null, empty: Empty): FoldedCard {
  if (aufstellung === null || aufstellung.spieler.length === 0) {
    return { title, empty: { kind: empty, plural: SERVER_COPY.saison.spiel.aufstellung } };
  }
  const { startelf, bank } = COPY.shared;
  const starters = aufstellung.spieler.filter((entry) => entry.starts);
  const bench = aufstellung.spieler.filter((entry) => !entry.starts);
  const lines = linesOf(aufstellung.formation);
  const startPart =
    lines === null
      ? { head: startelf, content: rowOf(starters) }
      : { head: SERVER_COPY.saison.labelled(startelf, COPY.aufstellung.formations[aufstellung.formation]), content: pitchOf(lines, starters) };
  return {
    title,
    count: aufstellung.spieler.length,
    parts: [...(starters.length > 0 ? [startPart] : []), ...(bench.length > 0 ? [{ head: bank, content: rowOf(bench) }] : [])],
  };
}

function eventsOf(spiel: FLSpielJoined, tore: readonly FLSpielberichtScorerPublic[], cards: readonly FLSpielberichtCardPublic[]): Checkpoint[] {
  const words = SERVER_COPY.saison.spiel;
  const shorthand = { team1: { record: spiel.team1?.shorthand ?? "" }, team2: { record: spiel.team2?.shorthand ?? "" } };
  const events = [
    ...tore.map((tor) => ({ kind: "tor" as const, minute: tor.minute, tor })),
    ...cards.map((card) => ({ kind: "card" as const, minute: card.minute, card })),
  ].sort((one, other) => byMinute(one.minute, other.minute));
  const score = { team1: 0, team2: 0 };
  return events.map((event, index) => {
    if (event.kind === "card") {
      const { card } = event;
      return {
        id: `k${String(index)}`,
        point: { record: card.minute },
        mark: { colour: card.colour },
        title: words.event(words.card[card.colour], spielerName(card.spieler)),
        detail: shorthand[card.side],
      };
    }
    const { tor } = event;
    score[creditedSide(tor)] += 1;
    return {
      id: `t${String(index)}`,
      point: { record: tor.minute },
      title: words.event(tor.eigentor ? words.eigentor : COPY.spielplan.goal, spielerName(tor.spieler)),
      detail: SERVER_COPY.saison.labelled(shorthand[tor.side], { record: formatErgebnis(score) }),
    };
  });
}
