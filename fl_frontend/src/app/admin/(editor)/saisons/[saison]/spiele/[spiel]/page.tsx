import { notFound } from "next/navigation";

import { boxRulesOf } from "@/core/action";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatDate, timeOf } from "@/core/format";
import { FLSonderereignis } from "@/core/generated/client/types";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { AUFSTELLUNG_CHIP, STARTERS_MAX } from "@/features/aufstellungen/constants";
import { vorschlagActs, zusageAct } from "@/features/spielbestaetigungen/answerActs";
import { ZusageDialog } from "@/features/spielbestaetigungen/ZusageDialog";
import { adminSpielChipOf, adminSpielName, previewOf, quelleWords, sonderereignisCalloutOf } from "@/features/spiele/blocks";
import { byMinute, creditedSide, isForfeit, isNoShow } from "@/features/spiele/ergebnis";
import { getAdminSpiel } from "@/features/spiele/queries";
import { saveSpiel } from "@/features/spiele/saveSpiel";
import { NOBODY, requiredOf, takesNoErgebnis, valuesOf } from "@/features/spiele/spielValues";
import { spielerName } from "@/features/spieler/spielerName";
import { createSpielort } from "@/features/spielorte/createSpielort";
import { austrittChip } from "@/features/teams/team";
import { AGREED_CHIP, DECLINED_CHIP, EXPIRED_CHIP, KEPT_CHIP, owedChip } from "@/kit/stateChips";
import { adminIdParamOf } from "@/shared/utils/adminRead";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { enterStandInZusage } from "./enterStandInZusage";
import { SpielEditor } from "./SpielEditor";

import type { Copy, Words } from "@/core/copy";
import type {
  FLSpielberichtCard,
  FLSpielberichtScorer,
  FLSpielbestaetigungEditorRow,
  FLSpieleAdminSingleResponse,
  FLSpielEditorBericht,
  FLSpielEditorSchiedsrichter,
  FLSpielJoinedAdmin,
  FLSpielTeamFieldJoined,
} from "@/core/generated/client/types";
import type { SpielValues } from "@/features/spiele/spielValues";
import type { AnswerRow } from "@/kit/AnswerRows";
import type { CardActRowProps } from "@/kit/Card";
import type { Option } from "@/kit/OptionList";
import type { TableHead, TableRow } from "@/kit/Table";
import type { Metadata } from "next";
import type { ReactElement } from "react";
import type { Adoption, Spielbericht, Team } from "./SpielEditor";

type Props = PageProps<"/admin/saisons/[saison]/spiele/[spiel]">;

const WORDS = ADMIN_COPY.spiel;

const SONDEREREIGNISSE: Readonly<Record<FLSonderereignis, Copy>> = {
  ausgefallen: COPY.spielplan.sonderereignis.ausgefallen,
  nichtantreten_team1: WORDS.nichtantretenTeam1,
  nichtantreten_team2: WORDS.nichtantretenTeam2,
  abgebrochen: COPY.spielplan.sonderereignis.abgebrochen,
  annulliert: COPY.spielplan.sonderereignis.annulliert,
  spielverlust_team1: WORDS.spielverlustTeam1,
  spielverlust_team2: WORDS.spielverlustTeam2,
};

const SPIELBERICHT_HEAD: TableHead = {
  nameLabel: COPY.shared.spieler,
  stack: true,
  columns: [
    { key: "event", label: WORDS.event },
    { key: "minute", label: COPY.spielplan.minute, figures: true },
    { key: "score", label: COPY.spielplan.ergebnis, figures: true },
  ],
};

/** `null` too for a fixture of another season than the address names. */
async function findSpiel(params: Props["params"]): Promise<FLSpieleAdminSingleResponse | null> {
  const spiel = await adminIdParamOf(params, "spiel");
  const { saison } = await params;
  const view = spiel === null ? null : await getAdminSpiel(spiel);
  return view === null || view.spiel.saison_id !== saison ? null : view;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return metadataFor(findSpiel(params), ({ spiel }) =>
    pageMetadata(ROUTES.adminSpiel, ROUTES.adminSpiel.path(spiel.saison_id, spiel.id), { title: adminSpielName(spiel) }),
  );
}

function spielerOf(bericht: FLSpielEditorBericht, spielerId: string | null): Words {
  const named = spielerId === null ? undefined : bericht.named.find((spieler) => spieler.spieler_id === spielerId);
  return named === undefined ? COPY.shared.anonymous : spielerName(named);
}

/** Read-only, since the report's referee writes them: its goals and cards by minute, each card's pupil named. */
function berichtRows(spiel: FLSpielJoinedAdmin, bericht: FLSpielEditorBericht): TableRow[] {
  const words = SERVER_COPY.saison.spiel;
  const plaques = { team1: spiel.team1?.shorthand ?? null, team2: spiel.team2?.shorthand ?? null };
  const score = { team1: 0, team2: 0 };
  const rowOf = (id: string, entry: FLSpielberichtCard | FLSpielberichtScorer, cells: TableRow["cells"]) => {
    const plaque = plaques[entry.side];
    const row: TableRow = { id, name: spielerOf(bericht, entry.spieler_id), ...(plaque === null ? {} : { plaque: { record: plaque } }), cells };
    return { minute: entry.minute, row };
  };
  // Each sort is stable, so entries in the same minute keep the report's order, its goals before its cards.
  const goals = bericht.scorers
    .map((tor, index) => ({ tor, index }))
    .toSorted((one, other) => byMinute(one.tor.minute, other.tor.minute))
    .map(({ tor, index }) => {
      score[creditedSide(tor)] += 1;
      const event = tor.eigentor ? words.eigentor : COPY.spielplan.goal;
      return rowOf(`t${String(index)}`, tor, { event, minute: { record: tor.minute }, score: COPY.spielplan.score(score, null) });
    });
  // A card moves no score, so its row leaves that cell empty.
  const cards = bericht.cards.map((card, index) =>
    rowOf(`k${String(index)}`, card, { event: words.card[card.colour], minute: { record: card.minute } }),
  );
  return [...goals, ...cards].toSorted((one, other) => byMinute(one.minute, other.minute)).map(({ row }) => row);
}

/** The report's section: none of its entries where it names other clubs than the sides, whose plaques they would take. */
function spielberichtOf(spiel: FLSpielJoinedAdmin, bericht: FLSpielEditorBericht | null): Spielbericht {
  const shown = { head: SPIELBERICHT_HEAD, plural: SERVER_COPY.saison.spiel.toreAndCards };
  if (bericht === null) return { ...shown, rows: [], remarks: null, sidesChanged: null, setAside: null };
  if (bericht.sides_changed.length > 0) {
    return { ...shown, rows: [], remarks: null, sidesChanged: SERVER_COPY.overview.spielbericht.sides_changed, setAside: null };
  }
  const proposal = bericht.state === "set_aside" ? proposalOf(spiel, bericht) : null;
  return {
    ...shown,
    rows: berichtRows(spiel, bericht),
    remarks: bericht.remarks === null ? null : { record: bericht.remarks },
    sidesChanged: null,
    setAside: proposal === null ? null : COPY.shared.line([proposal.text, COPY.shared.toast.done.discard]),
  };
}

/** The report's proposed result, as its line says it and as the fields hold it: `null` where it proposes none. */
function proposalOf(spiel: FLSpielJoinedAdmin, bericht: FLSpielEditorBericht): Pick<Adoption, "text" | "values"> | null {
  const { team1_tore: tore1, team2_tore: tore2, elfmeterschiessen, sonderereignis } = bericht.ergebnis_vorschlag;
  const sonderereignisValue = sonderereignis ?? "";
  const event = sonderereignisCalloutOf({ ...spiel, sonderereignis, ergebnis: null })?.title ?? null;
  // The remarks stand further down, so the line beside „Übernehmen“ says that there are some.
  const remarks = bericht.remarks === null ? null : COPY.spielplan.remarks;
  // A no-show's goals are the award the write composes: the proposal names the side that stayed away alone.
  if (isNoShow(sonderereignis)) {
    return event === null
      ? null
      : {
          text: WORDS.fromSpielbericht(COPY.shared.line([event, remarks])),
          values: { sonderereignis: sonderereignisValue, hasErgebnis: false, tore1: "", tore2: "" },
        };
  }
  if (tore1 === null || tore2 === null) return null;
  const values: Partial<SpielValues> = {
    sonderereignis: sonderereignisValue,
    hasErgebnis: true,
    tore1: String(tore1),
    tore2: String(tore2),
    elfmeterschiessen1: elfmeterschiessen === null ? "" : String(elfmeterschiessen.team1),
    elfmeterschiessen2: elfmeterschiessen === null ? "" : String(elfmeterschiessen.team2),
  };
  const score = COPY.spielplan.score({ team1: tore1, team2: tore2 }, elfmeterschiessen);
  return { text: WORDS.fromSpielbericht(COPY.shared.line([score, event, remarks])), values };
}

/**
 * An open report's proposal, judged as the save judges it: one leaving a box the save needs empty, a level abandoned
 * group match in a season of shoot-outs, is never adopted.
 */
function adoptionOf(view: FLSpieleAdminSingleResponse): Adoption | null {
  const { spiel, spielbericht: bericht } = view;
  if (bericht === null || (bericht.state !== "proposed" && bericht.state !== "differing")) return null;
  const proposal = proposalOf(spiel, bericht);
  if (proposal === null) return null;
  const adopted = { ...valuesOf(spiel), ...proposal.values, sonderereignis: bericht.ergebnis_vorschlag.sonderereignis };
  const refused = requiredOf(adopted, spiel.saison_phase, view.elfmeterschiessen_in_gruppenphase).some((box) => box in proposal.values);
  return { ...proposal, version: bericht.version, differing: bericht.state === "differing", adoptable: !refused };
}

type Slot = { date: string | null; time: string | null };
type Standing = Pick<FLSpielJoinedAdmin, "sonderereignis">;

const ANSWER_MISSING = SERVER_COPY.overview.missing(COPY.spielplan.answer);

/**
 * Asked nothing about the match as it stands: no row, one about a left slot holding no answer, one a call-off ended
 * unanswered or since undone, or one nobody could be mailed on, in time or lapsed.
 */
const notAsked = (row: FLSpielbestaetigungEditorRow | undefined, spiel: Standing): boolean =>
  row === undefined ||
  (row.state === "invalid" && row.answer === null) ||
  (row.state === "cancelled" && (row.answer === null || spiel.sonderereignis === null)) ||
  ((row.state === "valid" || row.state === "expired") && row.asked_at === null);

const asksAbout = (row: FLSpielbestaetigungEditorRow, slot: Slot): boolean =>
  row.ansetzung.date === slot.date && row.ansetzung.time === slot.time;

/**
 * `requestOn` is the day the hourly pass first asks a party it has not asked about the match as it stands; a row minted
 * while its club held no confirmed seat is asked once one confirms, on no day the read can name, or never once lapsed.
 */
function answerRow(
  id: string,
  name: Words,
  plaque: string | null,
  row: FLSpielbestaetigungEditorRow | undefined,
  spiel: Slot & Standing,
  requestOn: string | null,
): AnswerRow {
  const shown = { id, name, ...(plaque === null ? {} : { plaque: { record: plaque } }) };
  // Both wait in the warn hue, a party never asked on the league and one asked on its answer; `notAsked` holds the
  // missing row too, but only the test here narrows the type for the branches below.
  if (row === undefined || notAsked(row, spiel)) {
    const unmailed = row?.state === "valid" || row?.state === "expired";
    const line = requestOn === null || unmailed ? SERVER_COPY.overview.notAsked : SERVER_COPY.overview.requestOn(dayOf(requestOn));
    return { ...shown, chip: { tone: "warn", label: COPY.template.open }, line };
  }
  if (row.state === "expired") {
    // An exit or a decision that ended it before its answer was due ended it on no day, so the answer reads as missing.
    const line = row.lapsed_on === null ? ANSWER_MISSING : COPY.shared.onDay(dayOf(row.lapsed_on));
    return { ...shown, chip: EXPIRED_CHIP, line };
  }
  const { answer } = row;
  // Unanswered and in time: its party may still answer, a referee until the slot's day, which no deadline binds.
  if (answer === null) return { ...shown, chip: owedChip(ANSWER_MISSING), line: COPY.shared.answerBy(dayOf(row.due_by)) };
  const chip = answer.kind === "agreed" ? AGREED_CHIP : DECLINED_CHIP;
  // A party agreeing gives no reason, so an agreement's is the league's own: how the agreement it entered reached it.
  const reason = answer.reason === null ? {} : { reason: { record: answer.reason } };
  // An answer about a slot the match has left stands beside that slot; one about the slot it still holds is drawn as
  // given, since „Bisher“ beside the match's own slot would name a move that never happened.
  if ((row.state === "invalid" || row.state === "cancelled") && !asksAbout(row, spiel)) {
    const left = SERVER_COPY.saison.labelled(
      COPY.shared.facts.before,
      COPY.spielplan.when(dayOf(row.ansetzung.date), timeOf(row.ansetzung.time)),
    );
    return { ...shown, chip, line: left, ...reason };
  }
  // A decline whose proposal the league discarded counts as agreed, but its club never agreed.
  if (row.state === "agreed" && answer.kind === "declined") {
    return { ...shown, chip: KEPT_CHIP, line: ADMIN_COPY.actionLog.action["spielbestaetigung.vorschlag_discarded"], ...reason };
  }
  const day: Words = answer.by.kind === "admin" ? WORDS.enteredByLeague : { record: formatDate(dayOf(answer.at)) };
  const { vorschlag } = answer;
  const line =
    vorschlag === null
      ? day
      : SERVER_COPY.saison.labelled(day, COPY.spielplan.proposed(COPY.spielplan.when(dayOf(vorschlag.date), timeOf(vorschlag.time))));
  return { ...shown, chip, line, ...reason };
}

/** The Übersicht's acts, offered here wherever the write takes them, though the Übersicht lists an answer only once due. */
function actsOf(row: FLSpielbestaetigungEditorRow | undefined, name: Words, slot: Slot): ReactElement | undefined {
  if (row === undefined) return undefined;
  if (row.vorschlag_open !== null) return vorschlagActs(row.id, slot, { vorschlag: row.vorschlag_open, reason: row.answer?.reason ?? null });
  return row.enterable ? zusageAct([{ id: row.id, name }]) : undefined;
}

/**
 * The referee who last declined the slot the match holds, whose decline took the booking off, by their role alone once
 * retired, since the read names live and booked referees only.
 */
function declinedSchiedsrichterOf(view: FLSpieleAdminSingleResponse): { name: Words; row: FLSpielbestaetigungEditorRow } | null {
  const row = view.spielbestaetigungen.find(
    (each) => each.party.kind === "schiedsrichter" && each.answer?.kind === "declined" && asksAbout(each, view.spiel),
  );
  if (row === undefined) return null;
  const { party } = row;
  const person = view.schiedsrichter.find(({ id }) => party.kind === "schiedsrichter" && id === party.schiedsrichter_id);
  return { name: person === undefined ? COPY.shared.schiedsrichter : { record: person.name }, row };
}

/** By each party's newest row, a closed one too, which still holds the answer or that it lapsed. */
function answerRows(view: FLSpieleAdminSingleResponse, closed: boolean): AnswerRow[] {
  const { spiel, spielbestaetigungen: rows } = view;
  const party = (id: string, name: Words, plaque: string | null, row: FLSpielbestaetigungEditorRow | undefined, standIn = false) => {
    // An event ends every question still owed, so only an answer given before it shows, and a stand-in's, whose Zusage
    // the read serves as enterable where the match was played all the same.
    if (spiel.sonderereignis !== null && !standIn && (row === undefined || row.answer === null)) return [];
    // Nobody is asked any more in a finished season or about a match holding its result, so a party never asked shows no
    // row, save a stand-in, whose Zusage the league may still enter.
    if ((closed || spiel.ergebnis !== null) && !standIn && notAsked(row, spiel)) return [];
    const shown = answerRow(id, name, plaque, row, spiel, view.request_on);
    // A booking no pass will ask, a match-day stand-in's, whose Zusage the league enters itself.
    if (standIn) {
      const acts = (
        <ZusageDialog
          parties={[{ id: spiel.id, name }]}
          run={enterStandInZusage}
          rules={boxRulesOf(enterStandInZusage)}
        />
      );
      return [{ ...shown, line: SERVER_COPY.overview.withoutRequest, acts }];
    }
    const acts = closed ? undefined : actsOf(row, name, spiel);
    return [{ ...shown, ...(acts === undefined ? {} : { acts }) }];
  };
  // The rows are served newest first, so a party's first row is its newest.
  const teamRows = (side: "team1" | "team2", team: FLSpielTeamFieldJoined | null) =>
    team === null
      ? []
      : party(
          side,
          { record: team.name },
          team.shorthand,
          rows.find((row) => row.party.kind === "team" && row.party.team_id === team.team_id),
        );
  const schiedsrichterRows = () => {
    const booked = spiel.schiedsrichter;
    if (booked === null) {
      const declined = declinedSchiedsrichterOf(view);
      return declined === null ? [] : party("schiedsrichter", declined.name, null, declined.row);
    }
    // A booking naming nobody, which an erasure leaves on a played match, has no party to ask or to answer.
    if (booked.name === null) return [];
    const row = rows.find((each) => each.party.kind === "schiedsrichter" && each.party.schiedsrichter_id === booked.schiedsrichter_id);
    return party("schiedsrichter", { record: booked.name }, null, row, view.stand_in_enterable);
  };
  return [...teamRows("team1", spiel.team1), ...teamRows("team2", spiel.team2), ...schiedsrichterRows()];
}

/**
 * A match served without marks or of a finished season owes no line-up, yet the league may still have entered one, so
 * its rows say only what is stored.
 */
function aufstellungRows(view: FLSpieleAdminSingleResponse, closed: boolean): Array<CardActRowProps & { id: string }> {
  const { spiel, aufstellungen, aufstellung_marks: marks } = view;
  if (spiel.date === null || spiel.time === null) return [];
  const words = COPY.aufstellung;
  return (["team1", "team2"] as const).flatMap((side) => {
    const team = spiel[side];
    if (team === null) return [];
    const stored = aufstellungen[side];
    // The served marks never read the season, so the page judges a finished one itself.
    const mark = closed ? null : marks[side];
    // A club gone by the match's day owes no line-up, so its row says why; else the club's lock locks nothing for the
    // league, which still enters the line-up, and a missing one past it is overdue here.
    const chip =
      team.exited !== null
        ? austrittChip(team.exited)
        : mark === null || mark.stored
          ? undefined
          : AUFSTELLUNG_CHIP[mark.phase === "locked" ? "overdue" : mark.phase];
    const line = stored !== null ? words.counts(stored.count, stored.starters, STARTERS_MAX) : mark !== null ? words.missing : undefined;
    return [
      {
        id: side,
        href: ROUTES.adminAufstellung.path(spiel.saison_id, spiel.id, team.team_id),
        name: words.ofTeam({ record: team.name }),
        ...(chip === undefined ? {} : { chip }),
        ...(line === undefined ? {} : { line }),
      },
    ];
  });
}

/** A referee's note in the picker, by the reason the save refuses to book them onto the match as it stands. */
function refusalNote(refusal: NonNullable<FLSpielEditorSchiedsrichter["refusal"]>): Copy {
  switch (refusal.reason) {
    case "retired":
      return COPY.shared.retired;
    case "unconfirmed":
      return COPY.shared.state.unconfirmed;
    case "without_schein":
      return COPY.shared.state.withoutSchein;
    case "schein_expires":
      return COPY.shared.validUntil(dayOf(refusal.schein_expires_on));
    case "own_team":
      return WORDS.ownTeamPlays;
  }
}

function teamsOf(view: FLSpieleAdminSingleResponse): Team[] | null {
  return (
    view.teams?.map((team) =>
      team.fieldable
        ? { id: team.id, name: team.name, shorthand: team.shorthand }
        : { id: team.id, name: team.name, shorthand: team.shorthand, note: team.on_spieltag ? WORDS.onSpieltag : ADMIN_COPY.departed },
    ) ?? null
  );
}

export default async function SpielEditorPage({ params }: Props) {
  const view = await findSpiel(params);
  if (view === null) notFound();
  const { spiel: saved } = view;
  // A finished season's matches take no write (`saison_past`), so the editor opens on one read-only.
  const closed = view.saison_status === "past";

  // An event recording the match waits for the season's start, and a forfeit needs both sides: the write refuses
  // either, so it is offered disabled. A call-off and a strike-out record nothing and stay open before the start.
  const begun = view.saison_begun;
  const bothSides = saved.team1 !== null && saved.team2 !== null;
  // The booked referee's note, on a match still to be played alone, as the save judges a kept booking: on one played, the
  // served reason can name a licence lapsed since, which no save judges any more.
  const booked = view.schiedsrichter.find((person) => person.id === saved.schiedsrichter?.schiedsrichter_id);
  const bookedRefusal =
    booked !== undefined && booked.refusal !== null && saved.ergebnis === null && !takesNoErgebnis(saved.sonderereignis)
      ? refusalNote(booked.refusal)
      : undefined;

  const sonderereignisse: Option[] = [
    { id: "", label: COPY.spielplan.sonderereignis.none },
    ...Object.values(FLSonderereignis).map((sonderereignis): Option => {
      const label = SONDEREREIGNISSE[sonderereignis];
      if (!begun && !takesNoErgebnis(sonderereignis)) return { id: sonderereignis, label, isDisabled: true, note: ADMIN_COPY.untilStart };
      return !bothSides && isForfeit(sonderereignis)
        ? { id: sonderereignis, label, isDisabled: true, note: ADMIN_COPY.bothTeamsLocked }
        : { id: sonderereignis, label };
    }),
  ];

  return (
    <SpielEditor
      title={adminSpielName(saved)}
      chip={adminSpielChipOf(saved)}
      preview={previewOf(saved)}
      record={{ id: saved.id, version: saved.version, values: valuesOf(saved) }}
      spielNr={saved.spiel_nr}
      {...(view.spieltag_start === null || view.spieltag_end === null
        ? {}
        : { dateBound: WORDS.inSpieltag(dayOf(view.spieltag_start), dayOf(view.spieltag_end)) })}
      phase={saved.saison_phase}
      elfmeterschiessenInGruppenphase={view.elfmeterschiessen_in_gruppenphase}
      begun={begun}
      sides={{
        team1: saved.team1 === null ? null : { name: { record: saved.team1.name }, plaque: { record: saved.team1.shorthand } },
        team2: saved.team2 === null ? null : { name: { record: saved.team2.name }, plaque: { record: saved.team2.shorthand } },
      }}
      quellen={{ team1: quelleWords(saved.team1_quelle)?.long ?? null, team2: quelleWords(saved.team2_quelle)?.long ?? null }}
      teams={teamsOf(view)}
      spielorte={view.spielorte.map((spielort) => ({
        // The match's own retired venue stays in the list, marked and not to be chosen again once left.
        option:
          spielort.inactive_since === null
            ? { id: spielort.id, label: { record: spielort.name } }
            : { id: spielort.id, label: { record: spielort.name }, isDisabled: true, note: COPY.shared.retired },
        price: spielort.default_mietpreis,
      }))}
      schiedsrichter={[
        // A booking naming nobody, offered only where the match holds one, so a save keeps it and its fee: the write makes
        // none.
        ...(saved.schiedsrichter !== null && saved.schiedsrichter.schiedsrichter_id === null
          ? [{ option: { id: NOBODY, label: COPY.shared.nobody }, price: saved.schiedsrichter.payment }]
          : []),
        ...view.schiedsrichter.map((person): { option: Option; price: number | null } => ({
          // A referee the save refuses to book here is listed, so they read as unbookable and never as missing, with the
          // reason the save gives; the match's own retired referee stays listed as its retired venue does.
          option:
            person.refusal === null
              ? { id: person.id, label: { record: person.name } }
              : {
                  id: person.id,
                  // An unconfirmed entry holds no names yet, so the read names it by its address.
                  label: person.refusal.reason === "unconfirmed" ? { record: person.name, address: true } : { record: person.name },
                  isDisabled: true,
                  note: refusalNote(person.refusal),
                },
          price: person.default_payment,
        })),
      ]}
      {...(bookedRefusal === undefined ? {} : { bookedRefusal })}
      sonderereignisse={sonderereignisse}
      rules={boxRulesOf(saveSpiel)}
      spielbericht={spielberichtOf(saved, view.spielbericht)}
      adoption={adoptionOf(view)}
      showsBericht={view.spielbericht?.version ?? null}
      answers={answerRows(view, closed)}
      aufstellungen={aufstellungRows(view, closed)}
      photos={view.photo_ids}
      withoutEinwilligung={view.without_einwilligung}
      spielortRules={boxRulesOf(createSpielort)}
      {...(closed ? { closed: SERVER_COPY.refusalLine.saison_past } : {})}
      // A planned season's match page answers not found to the public, so the strip offers none.
      {...(view.saison_status === "future" ? {} : { spielPage: ROUTES.spiel.path(saved.saison_id, saved.id) })}
    />
  );
}
