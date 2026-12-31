"use client";

import { startTransition, useState } from "react";

import { KOSTENANTEIL_CAP_EUROS } from "@/core/bounds";
import { textOf } from "@/core/copy";
import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { formatNumber } from "@/core/format";
import { FLSonderereignis } from "@/core/generated/client/types";
import { takesPlace } from "@/core/sonderereignis";
import { removePicture } from "@/features/reports/removalActs";
import { isForfeit, scoreOutcome } from "@/features/spiele/ergebnis";
import { saveSpiel } from "@/features/spiele/saveSpiel";
import { adoptsBerichtOf, ergebnisOf, requiredOf, takesNoErgebnis } from "@/features/spiele/spielValues";
import { byShirtNumber } from "@/features/spieler/spielerName";
import { createSpielort } from "@/features/spielorte/createSpielort";
import { SpielortFields } from "@/features/spielorte/SpielortFields";
import { AdoptLine } from "@/kit/AdoptLine";
import { AnswerRows } from "@/kit/AnswerRows";
import { BlockBox } from "@/kit/BlockBox";
import { Callout } from "@/kit/Callout";
import { CardActRow } from "@/kit/Card";
import { CardFold } from "@/kit/CardFold";
import { ComboBox } from "@/kit/ComboBox";
import { DateField } from "@/kit/DateField";
import { Dialog } from "@/kit/Dialog";
import { EditorPage } from "@/kit/EditorPage";
import { Facts } from "@/kit/Facts";
import { FieldPair } from "@/kit/FieldPair";
import { HeadedGroup } from "@/kit/GroupHead";
import { PictureEditor } from "@/kit/PictureGrid";
import { ScoreRows } from "@/kit/ScoreRows";
import { Section } from "@/kit/Section";
import { Select } from "@/kit/Select";
import { Switch } from "@/kit/Switch";
import { Table } from "@/kit/Table";
import { TextField } from "@/kit/TextField";
import { TimeField } from "@/kit/TimeField";
import { useEditor } from "@/kit/useEditor";

import { uploadPhoto } from "./photoActs";

import type { BoxRules } from "@/core/boxRules";
import type { Copy, LockReason, Words } from "@/core/copy";
import type { FLSaisonPhase, FLSpielEditorWithoutEinwilligung } from "@/core/generated/client/types";
import type { ErgebnisVorschlag, SpielValues } from "@/features/spiele/spielValues";
import type { AdoptActs } from "@/kit/AdoptLine";
import type { AnswerRow } from "@/kit/AnswerRows";
import type { CardActRowProps } from "@/kit/Card";
import type { ChipProps } from "@/kit/Chip";
import type { EditorPart, EditorSection } from "@/kit/EditorPage";
import type { Option } from "@/kit/OptionList";
import type { PageTitle } from "@/kit/RailFrame";
import type { ScoreOutcome, ScoreSide } from "@/kit/ScoreRows";
import type { TableHead, TableRow } from "@/kit/Table";
import type { EditorRecord } from "@/kit/useEditor";
import type { Route } from "next";

const WORDS = ADMIN_COPY.spiel;

export type Team = { id: string; name: string; shorthand: string; note?: Copy };

/**
 * `differing` where the stored result is not the proposal, which „Verwerfen“ then turns down; not `adoptable` where the
 * save would refuse the result it proposes.
 */
export type Adoption = ErgebnisVorschlag & { text: Copy; differing: boolean; adoptable: boolean };

/** The report's section: its goals and cards, its remarks, or in their place why they name other clubs. */
export type Spielbericht = {
  head: TableHead;
  rows: readonly TableRow[];
  plural: Copy;
  remarks: Words | null;
  sidesChanged: Copy | null;
  /** The proposal of a report a save set aside, which no press adopts any more. */
  setAside: Copy | null;
};

/** A picker's entry and the price it brings into the box under it, `null` where it holds none to bring. */
type Booking<Price extends number | null = number> = { option: Option; price: Price };

type Draft = SpielValues & { adopting: boolean; settingAside: boolean };

export function SpielEditor({
  title,
  chip,
  preview,
  record,
  spielNr,
  dateBound,
  phase,
  elfmeterschiessenInGruppenphase,
  begun,
  sides,
  quellen,
  teams,
  spielorte,
  schiedsrichter,
  bookedRefusal,
  rules,
  spielbericht,
  adoption,
  adoptedErgebnis,
  showsBericht,
  answers,
  aufstellungen,
  photos,
  withoutEinwilligung,
  spielortRules,
  closed,
  spielPage,
  ticketRefund,
}: {
  title: PageTitle;
  chip?: ChipProps;
  preview: Copy;
  record: EditorRecord<SpielValues>;
  spielNr: number;
  /** Under the date: the matchday's span, which bounds the day; none while the matchday holds no span. */
  dateBound?: Copy;
  phase: FLSaisonPhase;
  elfmeterschiessenInGruppenphase: boolean;
  /** The season has started: before it, the write takes no result, so the result's fields stand locked. */
  begun: boolean;
  sides: { team1: ScoreSide | null; team2: ScoreSide | null };
  quellen: { team1: Copy | null; team2: Copy | null };
  /** `null` on a group match, whose sides the draw sets. */
  teams: readonly Team[] | null;
  spielorte: readonly Booking[];
  schiedsrichter: ReadonlyArray<Booking<number | null>>;
  /** Why the save would refuse the stored booking on the next save moving the match's day or sides, the picker's note. */
  bookedRefusal?: Copy;
  /** Read on the server, where the save's lane is. */
  rules: BoxRules;
  spielbericht: Spielbericht;
  adoption: Adoption | null;
  /** The result of a report already adopted, as the fields hold it, which a save leaving another takes off the public page. */
  adoptedErgebnis?: Adoption["values"];
  /** The version of the report shown, `null` where none stands: a save leaving a result unlike it sets it aside. */
  showsBericht: number | null;
  answers: readonly AnswerRow[];
  aufstellungen: ReadonlyArray<CardActRowProps & { id: string }>;
  /** The ids of the match's photos. */
  photos: readonly string[];
  /** The match's people whom no photo may show, each once. */
  withoutEinwilligung: readonly FLSpielEditorWithoutEinwilligung[];
  /** Read on the server, where the venue create's lane is. */
  spielortRules: BoxRules;
  closed?: Copy;
  /** Only where the public may read the match's season. */
  spielPage?: Route;
  /** What calling the match off means for whoever bought a ticket online; none while the site sells none. */
  ticketRefund?: Copy;
}) {
  // A finished season's match takes no more goals or answers, so its empty lists say none was recorded, not „Noch keine“.
  const emptyKind = closed === undefined ? "none" : "unrecorded";
  // „Übernehmen“ and „Verwerfen“ pressed are each one of the draft's changes, so each counts, holds the way back and goes
  // with a discard like any field, even where no field changes; the save stamps the report with it, by its version.
  const editor = useEditor<Draft>(
    { ...record, values: { ...record.values, adopting: false, settingAside: false } },
    ({ changes: { adopting, settingAside: _settingAside, ...changes }, ...change }) =>
      saveSpiel({
        ...change,
        changes,
        adoptsBericht: adoptsBerichtOf(adoption, adopting === true, { ...record.values, ...changes }),
        showsBericht,
      }),
  );
  const { draft } = editor;
  const set = <Key extends keyof SpielValues>(key: Key, value: Draft[Key]) => {
    editor.set(key, value);
    // A field the proposal sets, changed after a press, takes the press back, as the line offering both comes back.
    if (adoption !== null && key in adoption.values) {
      editor.set("adopting", false);
      editor.set("settingAside", false);
    }
  };
  // „Verwerfen“ only against a stored result unlike the proposal, so a save changing no field sets the report aside; a
  // report offering neither act stands as the referee's word, waiting on the result the league saves.
  const adoptActsOf = (offered: Adoption): AdoptActs => {
    const onAdopt = () => {
      for (const [key, value] of Object.entries(offered.values)) {
        editor.set(key as keyof SpielValues, value);
      }
      editor.set("adopting", true);
    };
    const onDiscard = () => editor.set("settingAside", true);
    if (offered.adoptable) return offered.differing ? { onAdopt, onDiscard } : { onAdopt };
    return offered.differing ? { onDiscard } : { turnedDown: false };
  };
  // The create dialog, opened from the venue list's last entry with the name typed into the field; the dialog closes
  // this state itself when Next hides the page.
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  // The venue created is the one the match is moved to, so it stands in the box as one chosen from the list does.
  const createAndChoose = async (formData: FormData) => {
    const answer = await createSpielort(formData);
    if (answer.ok) {
      const mietpreis = formData.get("default_mietpreis");
      // A form's action runs in a transition, and an update after its `await` commits outside it.
      startTransition(() => {
        set("spielort", answer.value);
        if (typeof mietpreis === "string") set("mietpreis", mietpreis);
      });
    }
    return answer;
  };

  const callsOff = draft.sonderereignis !== "" && !takesPlace(draft.sonderereignis as FLSonderereignis);

  const teamOf = (id: string | null) => (id === null ? undefined : teams?.find((each) => each.id === id));
  // Each side's field named by its club, as it now stands in the draft, a club picked by hand with the plaque the
  // picker's list carries for it, and by its place while the side is open.
  const sideOf = (side: "team1" | "team2"): ScoreSide => {
    if (draft[side] === record.values[side] && sides[side] !== null) return sides[side];
    const team = teamOf(draft[side]);
    return team === undefined
      ? { name: COPY.shared.teamPair[side], plaque: null }
      : { name: { record: team.name }, plaque: { record: team.shorthand } };
  };
  const scoreSides: readonly [ScoreSide, ScoreSide] = [sideOf("team1"), sideOf("team2")];
  const sideNames: readonly [Words, Words] = [scoreSides[0].name, scoreSides[1].name];
  // Each forfeit by the club it goes against, as the side stands in the draft, since nothing on a group match's page
  // numbers the clubs.
  const { none, ausgefallen, nichtantreten, abgebrochen, annulliert } = COPY.spielplan.sonderereignis;
  const sonderereignisLabels: Readonly<Record<FLSonderereignis, Copy>> = {
    ausgefallen,
    nichtantreten_team1: nichtantreten(sideNames[0]),
    nichtantreten_team2: nichtantreten(sideNames[1]),
    abgebrochen,
    annulliert,
    spielverlust_team1: WORDS.spielverlust(sideNames[0]),
    spielverlust_team2: WORDS.spielverlust(sideNames[1]),
  };
  const bothSides = draft.team1 !== null && draft.team2 !== null;
  // An event recording the match waits for the season's start, and a forfeit needs both sides: the write refuses
  // either, so it is offered disabled. A call-off and a strike-out record nothing and stay open before the start.
  const sonderereignisLock = (id: FLSonderereignis): Copy | undefined => {
    if (!begun && !takesNoErgebnis(id)) return ADMIN_COPY.untilStart;
    return !bothSides && isForfeit(id) ? ADMIN_COPY.bothTeamsLocked : undefined;
  };
  const { takesErgebnis, scored, takesElfmeterschiessen: elfmeterschiessen } = ergebnisOf(draft, phase, elfmeterschiessenInGruppenphase);
  // Before the start the write takes no result: the fields stand locked, and a result stored earlier stands as it is.
  const ergebnisLocked = !begun;
  const locks: LockReason[] = ergebnisLocked ? ["untilStart"] : [];
  const elfmeterschiessenTyped = draft.elfmeterschiessen1 !== "" || draft.elfmeterschiessen2 !== "";
  // Whether the score, its shoot-out typed whole or left empty, is not the standing report's, proposed or adopted, a shoot-out
  // counted only while shown.
  const reported = adoption === null || adoption.differing ? adoptedErgebnis : adoption.values;
  const scoredValues: SpielValues = elfmeterschiessen ? draft : { ...draft, elfmeterschiessen1: "", elfmeterschiessen2: "" };
  const dropsBericht =
    reported !== undefined &&
    scored &&
    draft.tore1 !== "" &&
    draft.tore2 !== "" &&
    (!elfmeterschiessen || (draft.elfmeterschiessen1 === "") === (draft.elfmeterschiessen2 === "")) &&
    Object.entries(reported).some(([key, value]) => scoredValues[key as keyof SpielValues] !== value);
  const storedScore =
    record.values.hasErgebnis && record.values.tore1 !== "" && record.values.tore2 !== ""
      ? COPY.spielplan.score(
          { team1: Number(record.values.tore1), team2: Number(record.values.tore2) },
          record.values.elfmeterschiessen1 === "" || record.values.elfmeterschiessen2 === ""
            ? null
            : { team1: Number(record.values.elfmeterschiessen1), team2: Number(record.values.elfmeterschiessen2) },
        )
      : null;
  // A team's Kostenanteil as the boxes stand, half the rent and half the fee, a hidden box adding nothing, since the
  // save then sends no booking for it.
  const euros = (shown: boolean, typed: string) => (shown && typed !== "" ? Number(typed) : 0);
  const kostenanteil = (euros(draft.spielort !== null, draft.mietpreis) + euros(draft.schiedsrichter !== null, draft.payment)) / 2;
  // A warning alone: the teams may agree to more in text form, so the save still takes it.
  const overCap = kostenanteil > KOSTENANTEIL_CAP_EUROS ? { consequence: WORDS.kostenanteilOverCap(kostenanteil, KOSTENANTEIL_CAP_EUROS) } : {};

  const outcomeOf = (tore: readonly [string, string], elfmeterschiessenTore: readonly [string, string] | null): ScoreOutcome | null => {
    if (tore.includes("") || elfmeterschiessenTore?.includes("") === true) return null;
    const scored = { team1: Number(tore[0]), team2: Number(tore[1]) };
    const added = elfmeterschiessenTore === null ? null : { team1: Number(elfmeterschiessenTore[0]), team2: Number(elfmeterschiessenTore[1]) };
    return scoreOutcome(scored, added, sideNames);
  };

  /** A side's club picker: the clubs of the season, the other side's own and any the write would not field disabled. */
  const sidePicker = (side: "team1" | "team2", other: string | null) => (
    <Select
      label={COPY.shared.teamPair[side]}
      name={side}
      options={(teams ?? []).map((team): Option => {
        if (team.note !== undefined) return { id: team.id, label: { record: team.name }, isDisabled: true, note: team.note };
        return team.id === other
          ? { id: team.id, label: { record: team.name }, isDisabled: true, note: WORDS.onSpieltag }
          : { id: team.id, label: { record: team.name } };
      })}
      value={draft[side]}
      onChange={(id) => set(side, id)}
      {...(draft[side] !== record.values[side] && quellen[side] !== null ? { consequence: WORDS.replacesQuelle(quellen[side]) } : {})}
    />
  );

  // First on a knockout match, the clubs being what the rest of the match is about; a group match has none to pick.
  const begegnung: EditorSection | null =
    teams === null
      ? null
      : {
          id: "begegnung",
          title: WORDS.begegnung,
          fields: (
            <>
              {sidePicker("team1", draft.team2)}
              {sidePicker("team2", draft.team1)}
            </>
          ),
        };
  // Each side's line-up, which its own page saves: its rows lead there, edge to edge in a box of their own.
  const aufstellungSection =
    aufstellungen.length === 0
      ? []
      : [
          {
            id: "aufstellungen",
            block: (
              <Section
                title={COPY.aufstellung.plural}
                list={aufstellungen.map(({ id, ...row }) => (
                  <CardActRow
                    key={id}
                    {...row}
                  />
                ))}
              />
            ),
          },
        ];
  // As a picture shows them: each club's pupils by shirt, then its contact people, who wear no number, and last the referee.
  const notToShow = (["team1", "team2", null] as const)
    .map((side) => ({
      head: side === null ? COPY.shared.schiedsrichter : (sides[side]?.name ?? COPY.shared.noValue),
      people: withoutEinwilligung.filter((person) => person.side === side).toSorted(byShirtNumber),
    }))
    .filter(({ people }) => people.length > 0);
  // Open on a finished season's match too, since a final's photos may come after the season's end.
  const photoSection: EditorSection = {
    id: "photos",
    title: COPY.shared.photos,
    fields: (
      <PictureEditor
        pictures={photos}
        // Any reason serves, since a match picture's removal tells nobody one.
        remove={(id) => removePicture({ photo_id: id, reason: "other" })}
        upload={uploadPhoto}
        carry={{ spiel_id: record.id }}>
        {/* Folded, since it can name both squads whole. */}
        {notToShow.length > 0 && (
          <BlockBox>
            <CardFold
              title={WORDS.withoutEinwilligung}
              level={3}
              count={withoutEinwilligung.length}>
              {notToShow.map(({ head, people }) => (
                <HeadedGroup
                  key={textOf(head)}
                  text={head}
                  inset="rows"
                  level={4}>
                  {people.map(({ seat, nummer, name, website, instagram }, index) => {
                    const withheld = website === instagram ? null : WORDS.einwilligungWithheld[website ? "instagram" : "website"];
                    const notes = [seat && COPY.team.seatName[seat], withheld].filter((note) => note !== null);
                    return (
                      <CardActRow
                        key={index}
                        name={{ record: nummer === null ? name : `${nummer} ${name}` }}
                        line={notes.length === 0 ? undefined : COPY.shared.line(notes)}
                      />
                    );
                  })}
                </HeadedGroup>
              ))}
            </CardFold>
          </BlockBox>
        )}
      </PictureEditor>
    ),
  };
  const framed = (rest: readonly [EditorPart, ...EditorPart[]]): readonly [EditorPart, ...EditorPart[]] =>
    begegnung === null ? [...rest, ...aufstellungSection, photoSection] : [begegnung, ...rest, ...aufstellungSection, photoSection];

  return (
    <EditorPage
      title={title}
      chip={chip}
      lead={preview}
      editor={editor}
      rules={rules}
      requiredOf={(values) => requiredOf({ ...values, hasErgebnis: draft.hasErgebnis }, phase, elfmeterschiessenInGruppenphase)}
      closed={closed}
      locks={locks}
      {...(spielPage === undefined ? {} : { link: { href: spielPage, label: COPY.shared.toSpiel } })}
      sections={framed([
        {
          id: "ansetzung",
          title: WORDS.ansetzung,
          fields: (
            <>
              <Facts facts={[{ label: WORDS.spielNr, value: { record: formatNumber(spielNr) }, figures: true }]} />
              {/* A day and its time are one value, sharing their row at every width. */}
              <FieldPair>
                <DateField
                  label={COPY.spielplan.fact.date}
                  name="date"
                  description={dateBound}
                  value={draft.date}
                  onChange={(date) => set("date", date)}
                />
                <TimeField
                  label={COPY.spielplan.fact.time}
                  name="time"
                  value={draft.time}
                  onChange={(time) => set("time", time)}
                />
              </FieldPair>
              <ComboBox
                label={COPY.spielplan.fact.spielort}
                name="spielort"
                options={spielorte.map((spielort) => spielort.option)}
                value={draft.spielort}
                onChange={(spielort) => {
                  set("spielort", spielort);
                  // A venue chosen brings its own price, which the person may still change for this match.
                  const chosen = spielorte.find((each) => each.option.id === spielort);
                  if (chosen !== undefined) set("mietpreis", String(chosen.price));
                }}
                create={{
                  label: COPY.shared.withObject(COPY.spielplan.fact.spielort, "create"),
                  onCreate: (typed) => {
                    setNewName(typed);
                    setCreating(true);
                  },
                }}
              />
              {/* Revealed with the venue that decides it: a match at a venue pays for it, one with none pays nothing. */}
              {draft.spielort !== null && (
                <TextField
                  label={COPY.shared.mietpreis}
                  name="mietpreis"
                  holds={5}
                  kind="digits"
                  unit={COPY.shared.unit.euro}
                  value={draft.mietpreis}
                  onChange={(mietpreis) => set("mietpreis", mietpreis)}
                  // Under the fee once a referee is booked, so the line stands once, under the last box it adds.
                  {...(draft.schiedsrichter === null ? overCap : {})}
                />
              )}
              {/* The booking is the Ansetzung's, the fee under the referee as the price under the venue. */}
              <ComboBox
                label={COPY.shared.schiedsrichter}
                name="schiedsrichter"
                options={schiedsrichter.map((person) => person.option)}
                plural={COPY.shared.schiedsrichter}
                value={draft.schiedsrichter}
                onChange={(id) => {
                  set("schiedsrichter", id);
                  // A referee chosen brings their own fee, which the person may still change for this match; one with none
                  // empties the box, so no earlier referee's fee is booked onto them unseen.
                  const chosen = schiedsrichter.find((each) => each.option.id === id);
                  if (chosen !== undefined) set("payment", chosen.price === null ? "" : String(chosen.price));
                }}
                // Only while the box holds the stored booking, which a referee picked since replaces.
                {...(bookedRefusal !== undefined && draft.schiedsrichter === record.values.schiedsrichter
                  ? { consequence: bookedRefusal }
                  : {})}
              />
              {draft.schiedsrichter !== null && (
                <TextField
                  label={COPY.shared.payment}
                  name="payment"
                  holds={5}
                  kind="digits"
                  unit={COPY.shared.unit.euro}
                  value={draft.payment}
                  onChange={(payment) => set("payment", payment)}
                  {...overCap}
                />
              )}
              <Dialog
                title={COPY.shared.withObject(COPY.spielplan.fact.spielort, "create")}
                act={{ verb: "create", object: COPY.spielplan.fact.spielort }}
                run={createAndChoose}
                rules={spielortRules}
                open={{ isOpen: creating, onOpenChange: setCreating }}>
                <SpielortFields name={newName} />
              </Dialog>
            </>
          ),
        },
        {
          id: "ergebnis",
          title: COPY.spielplan.ergebnis,
          fields: (
            <>
              {/* Open only once both sides stand, and closed by a Sonderereignis composing the result or leaving none. */}
              <Switch
                label={COPY.shared.withObject(COPY.spielplan.ergebnis, "enter")}
                name="hasErgebnis"
                isSelected={scored}
                isDisabled={!bothSides || !takesErgebnis}
                isLocked={ergebnisLocked}
                onChange={(on) => set("hasErgebnis", on)}
                {...(ergebnisLocked
                  ? {}
                  : !takesErgebnis
                    ? { description: COPY.spielplan.bySonderereignis }
                    : bothSides
                      ? {}
                      : { description: ADMIN_COPY.bothTeamsLocked })}
              />
              {scored && (
                <ScoreRows
                  sides={scoreSides}
                  tore={{
                    label: COPY.shared.tore,
                    names: ["tore1", "tore2"],
                    values: [draft.tore1, draft.tore2],
                    onChange: (side, value) => set(side === 0 ? "tore1" : "tore2", value),
                    isLocked: ergebnisLocked,
                  }}
                  // A knockout match may leave it empty, it and the bracket after it waiting.
                  elfmeterschiessen={
                    elfmeterschiessen
                      ? {
                          label: COPY.spielplan.elfmeterschiessen,
                          head: COPY.spielplan.elfmeterschiessenShort,
                          names: ["elfmeterschiessen1", "elfmeterschiessen2"],
                          values: [draft.elfmeterschiessen1, draft.elfmeterschiessen2],
                          onChange: (side, value) => set(side === 0 ? "elfmeterschiessen1" : "elfmeterschiessen2", value),
                          isLocked: ergebnisLocked,
                        }
                      : null
                  }
                  outcome={outcomeOf(
                    [draft.tore1, draft.tore2],
                    elfmeterschiessen ? [draft.elfmeterschiessen1, draft.elfmeterschiessen2] : null,
                  )}
                  {...(dropsBericht
                    ? { consequence: WORDS.spielberichtDropped }
                    : phase !== "gruppenphase" && elfmeterschiessen && !elfmeterschiessenTyped
                      ? { consequence: COPY.spielplan.elfmeterschiessenMissing }
                      : {})}
                />
              )}
              {/* Offered until pressed, where the fields already hold the proposal too: only the press adopts it. */}
              {adoption !== null && !ergebnisLocked && !draft.adopting && !draft.settingAside && (
                <AdoptLine
                  text={adoption.text}
                  {...adoptActsOf(adoption)}
                />
              )}
              {/* What the result was saved against: a statement, not an act, so it stands before the start too. */}
              {spielbericht.setAside !== null && (
                <AdoptLine
                  text={spielbericht.setAside}
                  turnedDown
                />
              )}
            </>
          ),
        },
        // What happened beyond the play, which decides whether the Ergebnis box takes a result at all.
        {
          id: "sonderereignis",
          title: COPY.spielplan.sonderereignis.label,
          fields: (
            <Select
              label={COPY.spielplan.sonderereignis.label}
              labelHidden
              name="sonderereignis"
              options={[
                { id: "", label: none },
                ...Object.values(FLSonderereignis).map((id): Option => {
                  const label = sonderereignisLabels[id];
                  const locked = sonderereignisLock(id);
                  return locked === undefined ? { id, label } : { id, label, isDisabled: true, note: locked };
                }),
              ]}
              value={draft.sonderereignis}
              // „Keines“ is the entry `""`, a chosen key: only `null`, no entry at all, is dropped.
              onChange={(id) => {
                if (id !== null) set("sonderereignis", id);
              }}
              {...(storedScore !== null && !takesErgebnis
                ? { consequence: WORDS.ergebnisDropped(storedScore, callsOff ? ticketRefund : undefined) }
                : {})}
              {...(callsOff && ticketRefund !== undefined ? { description: ticketRefund } : {})}
              // Whether an abandoned match's score counts.
              {...(draft.sonderereignis === "abgebrochen"
                ? {
                    description: scored
                      ? COPY.spielplan.sonderereignis.consequence.abgebrochenScored
                      : COPY.spielplan.sonderereignis.consequence.abgebrochenOpen,
                  }
                : {})}
            />
          ),
        },
        {
          id: "spielbericht",
          // Its own section, the table edge to edge in its box, so the table's width is the box's, which picks its form.
          block: (
            <Section
              title={COPY.spielplan.spielbericht}
              // A report naming other clubs than the sides shows none of its entries, which would stand under the new sides.
              list={
                spielbericht.sidesChanged === null ? (
                  <Table
                    label={COPY.spielplan.spielbericht}
                    {...spielbericht.head}
                    rows={spielbericht.rows}
                    empty={{ kind: emptyKind, plural: spielbericht.plural }}
                    bare
                    stack
                  />
                ) : undefined
              }>
              {spielbericht.sidesChanged !== null ? (
                <Callout
                  tone="info"
                  title={spielbericht.sidesChanged}
                />
              ) : spielbericht.remarks !== null ? (
                <Facts
                  look="free"
                  facts={[{ label: COPY.spielplan.remarks, value: spielbericht.remarks }]}
                />
              ) : undefined}
            </Section>
          ),
        },
        {
          id: "confirmations",
          title: ADMIN_COPY.confirmations,
          fields: (
            <AnswerRows
              label={ADMIN_COPY.confirmations}
              rows={answers}
              empty={{ kind: emptyKind, plural: ADMIN_COPY.confirmations }}
            />
          ),
        },
      ])}
    />
  );
}
