import { COPY } from "@/core/copy/shared";
import { dayOf, formatDateWithWeekdayAndYear, formatTime, timeOf } from "@/core/format";
import { buildMapsSearchUrl } from "@/core/maps";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { takesPlace } from "@/core/sonderereignis";
import { spieltagLabel } from "@/features/spieltage/spieltagLabel";
import { austrittChip } from "@/features/teams/team";

import { isForfeit, isNoShow } from "./ergebnis";

import type { Copy, Words } from "@/core/copy";
import type { Pair } from "@/core/format";
import type {
  FLSonderereignis,
  FLSpielJoined,
  FLSpielJoinedAdmin,
  FLSpielPageResponse,
  FLSpielQuelle,
  FLSpielSideStanding,
  FLSpielSideStandings,
  FLSpielTeamFieldJoined,
} from "@/core/generated/client/types";
import type { TicketSale } from "@/core/tickets/sale";
import type { CardActRowProps } from "@/kit/Card";
import type { ChipProps } from "@/kit/Chip";
import type { Fact } from "@/kit/Facts";
import type { PageTitle } from "@/kit/RailFrame";
import type { SpielHeadProps } from "@/kit/SpielHead";
import type { SpielRowProps, SpielSide } from "@/kit/SpielRow";
import type { Outcome } from "@/kit/Timeline";
import type { Route } from "next";

/** A match's two sides, each a club or, while the draw has not settled it, where it comes from. */
type Sides = Pick<FLSpielJoined, "team1" | "team2" | "team1_quelle" | "team2_quelle">;

/** What a match's result is read from. */
type Played = Pick<FLSpielJoined, "ergebnis" | "elfmeterschiessen" | "team1" | "team2">;

/** What a match's row is built from. */
type Listed = Sides &
  Played &
  Pick<FLSpielJoined, "id" | "saison_id" | "for_third_place" | "date" | "time" | "sonderereignis" | "ansetzung_confirmed">;

/** A match's matchday as the page reads serve it beside the match: its `position`, and its phase's count of matchdays. */
type Spieltag = Pick<FLSpielPageResponse, "spieltag_position" | "count_spieltage_in_phase">;

/**
 * What a matchday is called where the page names a single one: as the Spielplan's tabs name it, a knockout round
 * spread over several matchdays numbered among them, and the third-place match by its own name.
 */
export function spieltagOf(spiel: Pick<FLSpielJoined, "saison_phase" | "for_third_place">, spieltag: Spieltag): Copy {
  if (spiel.for_third_place) return SERVER_COPY.saison.platz3;
  return spieltagLabel({ phase: spiel.saison_phase, ordinal: spieltag.spieltag_position, countInPhase: spieltag.count_spieltage_in_phase });
}

/**
 * A played match's goals as each side carries them, since the backend writes `ergebnis` from these and reads it only as
 * the mark that the match was played, so a hand edit holding it without both sides' goals shows none.
 */
function toreOf(spiel: Played): Pair | null {
  const team1 = spiel.team1?.tore ?? null;
  const team2 = spiel.team2?.tore ?? null;
  return spiel.ergebnis === null || team1 === null || team2 === null ? null : { team1, team2 };
}

/**
 * How a match went for one of its clubs by its goals, and `none` without a result. A shoot-out leaves a group match
 * drawn, as the Tabelle colours it, and decides a knockout match, which sends one of the two out.
 */
export function outcomeFor(spiel: FLSpielJoined, teamId: string): Outcome {
  const tore = toreOf(spiel);
  if (tore === null) return "none";
  const decisive = tore.team1 === tore.team2 && spiel.saison_phase !== "gruppenphase" ? (spiel.elfmeterschiessen ?? tore) : tore;
  const [own, other] = spiel.team1?.team_id === teamId ? [decisive.team1, decisive.team2] : [decisive.team2, decisive.team1];
  return own > other ? "won" : own < other ? "lost" : "drawn";
}

/** Where a side comes from while the draw has not settled it: short in its dashed plaque, in full as its name. */
export function quelleWords(quelle: FLSpielQuelle | null): { short: Copy; long: Copy } | null {
  if (quelle === null) return null;
  const { quelle: words } = COPY.spielplan;
  if (quelle.type === "gruppe")
    return { short: words.gruppeShort(quelle.gruppe, quelle.platz), long: words.gruppe(quelle.gruppe, quelle.platz) };
  return quelle.ausgang === "sieger"
    ? { short: words.siegerShort(quelle.spiel_nr), long: words.sieger(quelle.spiel_nr) }
    : { short: words.verliererShort(quelle.spiel_nr), long: words.verlierer(quelle.spiel_nr) };
}

/** A side's club, with the chip of its exit on a match the read dates on or after the day it left. */
function sideOf(team: FLSpielTeamFieldJoined | null, quelle: FLSpielQuelle | null): SpielSide {
  if (team !== null) {
    const known = { name: { record: team.name }, plaque: { record: team.shorthand }, logo: team.logo_id };
    return team.exited === null ? known : { ...known, chip: austrittChip(team.exited) };
  }
  const words = quelleWords(quelle);
  return words === null
    ? { name: COPY.spielplan.quelle.open, plaque: { quelle: null } }
    : { name: words.long, plaque: { quelle: words.short } };
}

/**
 * A side as a page names it where a read serves its club's name alone: the club, or „Noch offen“ while the draw has
 * not settled it, the word a list's row gives a side with no source to name.
 */
const sideName = (name: string | null): Words => (name === null ? COPY.spielplan.quelle.open : { record: name });

/** A match by its two sides, as every page about one match is titled, its tab and a row leading to it alike. */
export const spielName = (team1: string | null, team2: string | null): Copy => COPY.page.spiel(sideName(team1), sideName(team2));

/** A match as the administration names it: by its two clubs, else by its number while a side is open. */
export const adminSpielName = ({ team1, team2, spiel_nr }: Pick<FLSpielJoined, "team1" | "team2" | "spiel_nr">): Copy =>
  team1 === null || team2 === null ? COPY.spielplan.number(spiel_nr) : spielName(team1.name, team2.name);

/** The strip's title of a page about one match, named as `spielName` names it. */
export const spielTitle = (team1: string | null, team2: string | null): PageTitle => ({
  route: "spiel",
  team1: sideName(team1),
  team2: sideName(team2),
});

export function sidesOf(spiel: Sides): { team1: SpielSide; team2: SpielSide } {
  return { team1: sideOf(spiel.team1, spiel.team1_quelle), team2: sideOf(spiel.team2, spiel.team2_quelle) };
}

type Names = { team1: Words; team2: Words };

function namesOf(spiel: Sides): Names {
  const { team1, team2 } = sidesOf(spiel);
  return { team1: team1.name, team2: team2.name };
}

function ergebnisOf(spiel: Played): Pick<SpielRowProps, "result"> {
  const tore = toreOf(spiel);
  if (tore === null) return {};
  return { result: { tore, ...(spiel.elfmeterschiessen === null ? {} : { elfmeterschiessen: spiel.elfmeterschiessen }) } };
}

/** When a match is played, a day still to come promised for one alone that nothing befell. */
export const whenOf = (spiel: Pick<FLSpielJoined, "date" | "time"> & Partial<Pick<FLSpielJoined, "sonderereignis">>): Copy =>
  spiel.date === null && spiel.sonderereignis != null ? COPY.spielplan.neverDated : COPY.spielplan.when(dayOf(spiel.date), timeOf(spiel.time));

/** A match as a row of an administrator's page, leading to its editor. */
export const adminSpielRow = (spiel: FLSpielJoinedAdmin): CardActRowProps & { id: string } => ({
  id: spiel.id,
  href: ROUTES.adminSpiel.path(spiel.saison_id, spiel.id),
  name: adminSpielName(spiel),
  line: whenOf(spiel),
});

/**
 * The match editor's Vorschau: the match as it is stored, its pairing, when it is played and its result, else that none
 * is stored yet; an event that leaves it none adds nothing, since the editor's chip names it.
 */
export function previewOf(spiel: Sides & Played & Pick<FLSpielJoined, "date" | "time" | "sonderereignis">): Copy {
  const { team1, team2 } = sidesOf(spiel);
  const tore = toreOf(spiel);
  const result =
    tore !== null ? COPY.spielplan.score(tore, spiel.elfmeterschiessen) : spiel.sonderereignis === null ? COPY.spielplan.noErgebnis : null;
  return COPY.spielplan.preview(COPY.page.spiel(team1.name, team2.name), whenOf(spiel), result);
}

/**
 * What befell a match as its chip in the danger hue, a no-show's leaving the club to the struck side and saying it to a
 * screen reader, which hears no strike.
 */
function sonderereignisChip(sonderereignis: FLSonderereignis, names: Names): ChipProps {
  const label = sonderereignisOf(sonderereignis, names);
  return isNoShow(sonderereignis)
    ? { tone: "danger", label: COPY.spielplan.sonderereignis.nichtantretenChip, spoken: label }
    : { tone: "danger", label };
}

export const sonderereignisChipOf = (sonderereignis: FLSonderereignis, team1: string | null, team2: string | null): ChipProps =>
  sonderereignisChip(sonderereignis, { team1: sideName(team1), team2: sideName(team2) });

/**
 * How an event marks a match's row beside its chip: muted, the side that did not turn up struck; a match the league
 * declared lost was played, so its row stands unmuted with no side struck.
 */
function befellOf({ sonderereignis }: Pick<FLSpielJoined, "sonderereignis">): Pick<SpielRowProps, "muted" | "absent"> {
  if (sonderereignis === null) return {};
  if (isNoShow(sonderereignis)) return { muted: true, absent: sonderereignis === "nichtantreten_team1" ? "team1" : "team2" };
  return isForfeit(sonderereignis) ? {} : { muted: true };
}

/**
 * A match's state as every list shows it, the administration's included: what befell it, else „Vorläufig“ while its
 * clubs, asked about its date, have not both confirmed it and no result is entered.
 */
export function spielStateChipOf(
  spiel: Sides & Pick<FLSpielJoined, "sonderereignis" | "ansetzung_confirmed" | "ergebnis">,
): ChipProps | undefined {
  if (spiel.sonderereignis !== null) return sonderereignisChip(spiel.sonderereignis, namesOf(spiel));
  return spiel.ansetzung_confirmed === false && spiel.ergebnis === null ? { tone: "warn", label: COPY.spielplan.provisional } : undefined;
}

function rowOf(spiel: Listed, when: Copy, linked = true): SpielRowProps & { id: string } {
  const chip = spielStateChipOf(spiel);
  return {
    id: spiel.id,
    ...(linked ? { href: ROUTES.spiel.path(spiel.saison_id, spiel.id) } : {}),
    when,
    ...sidesOf(spiel),
    ...ergebnisOf(spiel),
    ...befellOf(spiel),
    ...(chip === undefined ? {} : { chip }),
  };
}

/**
 * A match as a row of a matchday's list, saying before its date what the matchday's head does not: a group match its
 * group, since one matchday holds every group's, and the third-place match its name, since the final's tab holds it.
 */
export function spielRowOf(spiel: Listed & Pick<FLSpielJoined, "saison_phase">): SpielRowProps & { id: string } {
  const when = whenOf(spiel);
  const gruppe = spiel.saison_phase === "gruppenphase" ? (spiel.team1 ?? spiel.team2)?.gruppe : undefined;
  const label = spiel.for_third_place ? SERVER_COPY.saison.platz3 : gruppe === undefined ? null : SERVER_COPY.saison.gruppe(gruppe);
  return rowOf(spiel, label === null ? when : SERVER_COPY.saison.labelled(label, when));
}

/**
 * A match as a row of a flat list, which no matchday's head stands over: a knockout match names its round before its
 * date, the third-place match by its own name, and a group match names none.
 */
export function flatSpielRowOf(spiel: Listed & Pick<FLSpielJoined, "saison_phase">): SpielRowProps & { id: string } {
  const when = whenOf(spiel);
  const round = spiel.for_third_place
    ? SERVER_COPY.saison.platz3
    : spiel.saison_phase === "gruppenphase"
      ? null
      : COPY.shared.phase[spiel.saison_phase];
  return rowOf(spiel, round === null ? when : SERVER_COPY.saison.labelled(round, when));
}

/**
 * A match under its own matchday's head, which names the third-place match; `linked` false where the public may not read
 * the season, whose match pages answer not found.
 */
export function headedSpielOf(
  spiel: Listed & Pick<FLSpielJoined, "saison_phase"> & Spieltag,
  linked = true,
): {
  head: Copy;
  spiel: SpielRowProps & { id: string };
} {
  return { head: spieltagOf(spiel, spiel), spiel: rowOf(spiel, whenOf(spiel), linked) };
}

/**
 * Where a group side stands, a link to its row of the Tabelle; a knockout side's round, a link to the match's card in
 * the tree.
 */
function standingOf(spiel: FLSpielJoined, team: FLSpielTeamFieldJoined | null, standing: FLSpielSideStanding | null, round: Copy) {
  if (team === null) return undefined;
  if (spiel.saison_phase !== "gruppenphase") return { text: round, href: `${ROUTES.kORunde.path(spiel.saison_id)}#${spiel.id}` };
  if (standing === null) return undefined;
  return {
    text: SERVER_COPY.saison.standing(standing.platz, standing.gruppe),
    href: `${ROUTES.tabelle.path(spiel.saison_id)}#${team.team_id}`,
  };
}

/**
 * The match's head, as its pop-up and its page show it: the matchday and the match's number over the pairing and its
 * score, each club linked to its page with where it stands under it, and the side that did not turn up struck.
 */
export function headOf(spiel: FLSpielJoined, spieltag: Spieltag, standings: FLSpielSideStandings): SpielHeadProps {
  const { team1, team2 } = sidesOf(spiel);
  const { absent } = befellOf(spiel);
  const round = spieltagOf(spiel, spieltag);
  // What befell the match stands in a box of its own under the head.
  const chip = spiel.sonderereignis === null ? spielStateChipOf(spiel) : undefined;
  const side = (shown: SpielSide, team: FLSpielTeamFieldJoined | null, standing: FLSpielSideStanding | null) => ({
    ...shown,
    ...(team === null ? {} : { href: ROUTES.team.path(spiel.saison_id, team.team_id) }),
    ...(team === null ? {} : { standing: standingOf(spiel, team, standing, round) }),
  });
  return {
    eyebrow: COPY.shared.line([round, COPY.spielplan.number(spiel.spiel_nr)]),
    team1: side(team1, spiel.team1, standings.team1),
    team2: side(team2, spiel.team2, standings.team2),
    ...ergebnisOf(spiel),
    ...(absent === undefined ? {} : { absent }),
    ...(chip === undefined ? {} : { chip }),
  };
}

/**
 * Who referees the match as the public read serves it: the name where it is published, „anonym“ where the booking is
 * served without one, and a dash where none is served.
 */
export function schiedsrichterOf(spiel: Pick<FLSpielJoined, "schiedsrichter">): Words {
  if (spiel.schiedsrichter === null) return COPY.shared.noValue;
  return spiel.schiedsrichter.name === null ? COPY.shared.anonymous : { record: spiel.schiedsrichter.name };
}

/**
 * The pop-up's four facts under its head in the order of the match page's tiles, an absent one a dash, the matchday and
 * the result being the head's.
 */
export function popupFactsOf(spiel: FLSpielJoined): Fact[] {
  const { fact } = COPY.spielplan;
  const { noValue } = COPY.shared;
  const day = dayOf(spiel.date);
  const time = timeOf(spiel.time);
  return [
    { label: fact.date, glyph: "calendar", value: day === null ? noValue : { record: formatDateWithWeekdayAndYear(day) }, figures: true },
    { label: fact.time, glyph: "time", value: time === null ? noValue : { record: formatTime(time) }, figures: true },
    { label: fact.schiedsrichter, glyph: "schiedsrichter", value: schiedsrichterOf(spiel) },
    spiel.spielort === null
      ? { label: fact.spielort, glyph: "spielorte", value: noValue }
      : {
          label: fact.spielort,
          glyph: "spielorte",
          link: { href: buildMapsSearchUrl(spiel.spielort.maps_query), label: { record: spiel.spielort.name } },
        },
    ...spielortNoteOf(spiel),
  ];
}

/** A match's tickets as its page and its pop-up show them: the way to buy, or what there is to know; nothing once it is called off. */
export function ticketsOf(
  { sonderereignis }: Pick<FLSpielJoined, "sonderereignis">,
  sale: TicketSale | null,
): { link: Route | null; facts: readonly Fact[] } {
  if (sale === null || !takesPlace(sonderereignis)) return { link: null, facts: [] };
  if (sale.kind === "open") return { link: sale.link, facts: [] };
  const { label, opens, soldOut } = SERVER_COPY.tickets;
  return { link: null, facts: [{ label, glyph: "tickets", value: sale.kind === "opens" ? opens(sale.at) : soldOut }] };
}

/** What a visitor has to know at the ground, while the match is still to come. */
export function spielortNoteOf({
  spielort,
  ergebnis,
  sonderereignis,
}: Pick<FLSpielJoined, "spielort" | "ergebnis" | "sonderereignis">): Fact[] {
  const note = spielort?.note ?? null;
  return note === null || ergebnis !== null || sonderereignis !== null
    ? []
    : [{ label: COPY.spielplan.fact.spielortNote, glyph: "info", value: { record: note } }];
}

/** What befell a match in a visitor's words: a no-show names the side that did not turn up. */
function sonderereignisOf(sonderereignis: FLSonderereignis, names: Names): Copy {
  const words = COPY.spielplan.sonderereignis;
  switch (sonderereignis) {
    case "nichtantreten_team1":
      return words.nichtantreten(names.team1);
    case "nichtantreten_team2":
      return words.nichtantreten(names.team2);
    case "spielverlust_team1":
    case "spielverlust_team2":
      return words.spielverlust;
    default:
      return words[sonderereignis];
  }
}

/**
 * What befell the match and what that means for its result, for the callout under its head, `null` where it is simply
 * played, a no-show naming no consequence since its awarded score stands above it.
 */
export function sonderereignisCalloutOf(
  spiel: Sides & Pick<FLSpielJoined, "sonderereignis" | "ergebnis">,
): { title: Copy; text?: Copy } | null {
  const sonderereignis = spiel.sonderereignis;
  if (sonderereignis === null) return null;
  const title = sonderereignisOf(sonderereignis, namesOf(spiel));
  const { consequence } = COPY.spielplan.sonderereignis;
  switch (sonderereignis) {
    case "nichtantreten_team1":
    case "nichtantreten_team2":
      return { title };
    case "spielverlust_team1":
      return { title, text: consequence.nichtantreten(namesOf(spiel).team2) };
    case "spielverlust_team2":
      return { title, text: consequence.nichtantreten(namesOf(spiel).team1) };
    case "abgebrochen":
      return { title, text: spiel.ergebnis === null ? consequence.abgebrochenOpen : consequence.abgebrochenScored };
    case "ausgefallen":
    case "annulliert":
      return { title, text: consequence.notScored };
  }
}
