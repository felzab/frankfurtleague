import { notFound } from "next/navigation";

import { COPY } from "@/core/copy/shared";
import { dayOf, formatDateWithWeekday, formatOrdinal, formatTime, formatYear, timeOf } from "@/core/format";
import { buildMapsSearchUrl } from "@/core/maps";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { STARTERS_MAX } from "@/features/aufstellungen/constants";
import { SpielPictures, viewedPicture } from "@/features/reports/PictureView";
import { getSpielPage, getTicketSale } from "@/features/saisons/queries";
import { listedSaisonOf } from "@/features/saisons/resolvers";
import { headOf, schiedsrichterOf, sidesOf, sonderereignisCalloutOf, spielortNoteOf, spieltagOf, ticketsOf } from "@/features/spiele/blocks";
import { byMinute, creditedSide, isForfeit } from "@/features/spiele/ergebnis";
import { TicketLink } from "@/features/spiele/TicketLink";
import { rolleMarkOf, shirtNumber, spielerName } from "@/features/spieler/spielerName";
import { linesOf, Pitch } from "@/kit/Pitch";
import { ReadFolds } from "@/kit/ReadFolds";
import { ReadMark, ReadMarkRow } from "@/kit/ReadMark";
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
  FLSpielSide,
} from "@/core/generated/client/types";
import type { PitchLines } from "@/kit/Pitch";
import type { FoldedCard } from "@/kit/ReadFolds";
import type { ReadFace } from "@/kit/ReadMark";
import type { ReadRecord } from "@/kit/ReadPage";
import type { SpielEvent } from "@/kit/SpielEvents";
import type { StatTile } from "@/kit/StatTiles";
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
export default async function SpielPage({ params }: Props) {
  return (
    <ReadPage
      scope="saison"
      {...await readRecord(params)}
    />
  );
}

async function readRecord(params: Props["params"]): Promise<ReadRecord> {
  const page = await readPage(params);
  const { spiel, standings, aufstellungen, bericht, photo_ids: photos } = page;
  const { team1, team2 } = sidesOf(spiel);
  const words = SERVER_COPY.saison.spiel;
  // The goals and cards as official: null until the report is adopted and where none is stored, so a result
  // without its report never reads as nobody having scored, which an adopted report's empty lists say.
  const official = bericht?.scorers == null || bericht.cards === null ? null : { tore: bericht.scorers, cards: bericht.cards };
  const tickets = ticketsOf(spiel, await getTicketSale(spiel.id));
  const facts = [...spielortNoteOf(spiel), ...tickets.facts];
  const teams = { team1: team1.name, team2: team2.name };
  const events = official === null ? [] : eventsOf(teams, official.tore, official.cards);
  const aufstellungHeld = [aufstellungen?.team1, aufstellungen?.team2].some((aufstellung) => (aufstellung?.spieler.length ?? 0) > 0);
  // A match behind it takes nothing more by rule: its line-ups were due before it, and a result entered by hand may never
  // get its report, so the page promises neither.
  const empty: Empty = spiel.ergebnis === null && spiel.sonderereignis === null ? "none" : "unrecorded";
  return {
    title: { route: "spiel", team1: team1.name, team2: team2.name },
    spiel: { head: headOf(spiel, page, standings), sonderereignis: sonderereignisCalloutOf(spiel) },
    ...(tickets.link === null
      ? {}
      : {
          acts: [
            <TicketLink
              key="tickets"
              href={tickets.link}
            />,
          ],
        }),
    groups: [
      { kind: "tiles", tiles: { layout: "five", items: tilesOf(spiel, page) } },
      ...(facts.length > 0 ? [{ kind: "facts" as const, facts }] : []),
      // Null until the line-ups are public, since „Noch keine Aufstellung“ would be untrue of a club that has saved one.
      ...(aufstellungen !== null && drawn(spiel.sonderereignis, aufstellungHeld)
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
              kind: "events" as const,
              label: words.toreAndCards,
              teams,
              items: events,
              // An adopted report is closed, so a list it leaves empty has nothing still to come.
              empty:
                official === null
                  ? { kind: empty, plural: words.officialToreAndCards }
                  : { kind: "unrecorded" as const, plural: words.toreAndCards },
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

/** How an empty list of the match reads: still to come, or not recorded. */
type Empty = "none" | "unrecorded";

/**
 * A pupil's mark: the photo, opening in the viewer with its „Melden“, or the shirt number over the published name; the
 * grey figure over „anonym“ for an entry naming nobody, which carries nothing that would say who it is.
 */
function faceOf(entry: FLAufstellungEntryPublic): ReadFace {
  const name = spielerName(entry);
  const mark = rolleMarkOf(entry.rolle);
  return {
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

/** The goals and cards in the order they fell, each goal under the side it counts for with the score after it. */
function eventsOf(
  teams: Record<FLSpielSide, Words>,
  tore: readonly FLSpielberichtScorerPublic[],
  cards: readonly FLSpielberichtCardPublic[],
): SpielEvent[] {
  const words = SERVER_COPY.saison.spiel;
  const events = [...tore, ...cards].sort((one, other) => byMinute(one.minute, other.minute));
  const score = { team1: 0, team2: 0 };
  return events.map((event) => {
    const { minute, side } = event;
    const name = spielerName(event.spieler);
    const club = teams[side];
    const drawn = { minute: words.minute(minute), name };
    if ("colour" in event) {
      const kind = words.card[event.colour];
      return { ...drawn, side, kind, colour: event.colour, spoken: words.spoken({ minute, kind, name, club, score: null }) };
    }
    const credited = creditedSide(event);
    score[credited] += 1;
    const after = { ...score };
    const kind = event.eigentor ? words.eigentor : COPY.spielplan.goal;
    return { ...drawn, side: credited, kind, score: after, spoken: words.spoken({ minute, kind, name, club, score: after }) };
  });
}
