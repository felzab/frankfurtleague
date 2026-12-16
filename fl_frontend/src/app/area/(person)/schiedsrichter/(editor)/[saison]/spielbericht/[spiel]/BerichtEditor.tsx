"use client";

import { AREA_COPY } from "@/core/copy/area";
import { COPY } from "@/core/copy/shared";
import { FLCardColour } from "@/core/generated/client/types";
import { admitsElfmeterschiessen, isNoShow, scoreOutcome } from "@/features/spiele/ergebnis";
import { CardMark } from "@/kit/CardMark";
import { Checkbox } from "@/kit/Checkbox";
import { Segmented } from "@/kit/ChoiceButtons";
import { ComboBox } from "@/kit/ComboBox";
import { EditorPage } from "@/kit/EditorPage";
import { RecordRows } from "@/kit/RecordRows";
import { ScoreRows } from "@/kit/ScoreRows";
import { Section, SectionRule } from "@/kit/Section";
import { Select } from "@/kit/Select";
import { TextField } from "@/kit/TextField";
import { useEditor } from "@/kit/useEditor";

import { counted, requiredOf, UNKNOWN_SPIELER } from "./berichtValues";

import type { ActionAnswer } from "@/core/action";
import type { BoxRules } from "@/core/boxRules";
import type { Copy, RecordText, Words } from "@/core/copy";
import type { FLSaisonPhase, FLSonderereignis, FLSpielSide } from "@/core/generated/client/types";
import type { CalloutProps } from "@/kit/Callout";
import type { ChipProps } from "@/kit/Chip";
import type { Option } from "@/kit/OptionList";
import type { PageTitle } from "@/kit/RailFrame";
import type { RowCells } from "@/kit/RecordRows";
import type { ScoreOutcome } from "@/kit/ScoreRows";
import type { EditorRecord, EditorSave } from "@/kit/useEditor";
import type { Route } from "next";
import type { BerichtValues, Card, Goal } from "./berichtValues";

type Cells = RowCells<Pick<Goal, "side" | "spieler_id" | "minute">>;

const WORDS = AREA_COPY.schiedsrichter.spielbericht;
const SPIEL = COPY.spielplan;
const MINUTE_UNIT = COPY.shared.unit.minute;

/** `plaque` is `null` on a knockout slot no club fills yet, whose segment then carries its place's name. */
type Side = { name: Words; plaque: RecordText | null };

const UNKNOWN = { id: UNKNOWN_SPIELER, label: COPY.shared.nobody };

/** A goal names its player, so „Anonym“ stands, not to be chosen, only on a goal stored without one. */
const unknownScorer = (spielerId: string | null): Option[] => (spielerId === UNKNOWN_SPIELER ? [{ ...UNKNOWN, isDisabled: true }] : []);

const unknownCarded = (): Option[] => [UNKNOWN];

const COLOURS = Object.values(FLCardColour).map((colour) => ({ id: colour, label: WORDS.colour[colour], mark: <CardMark colour={colour} /> }));

/** A list's rows compared by what they hold, so a row removed above another leaves the other unchanged. */
const itemsOf = (value: BerichtValues[keyof BerichtValues]) => [value].flat().map((item) => JSON.stringify(item));

/** How many goals and cards were entered, removed or corrected, and how many other fields differ. */
function changesIn(stored: BerichtValues, draft: BerichtValues): number {
  const changed = (Object.keys(stored) as (keyof BerichtValues)[]).map((field) => {
    const was = itemsOf(stored[field]);
    const is = itemsOf(draft[field]);
    return Math.max(was.filter((item) => !is.includes(item)).length, is.filter((item) => !was.includes(item)).length);
  });
  return changed.reduce((sum, count) => sum + count, 0);
}

/**
 * The report is a proposal, the result staying the administrator's to save; a no-show takes neither score nor goal,
 * its result following from the Sonderereignis.
 */
export function BerichtEditor({
  title,
  chip,
  lead,
  record,
  save,
  phase,
  elfmeterschiessenInGruppenphase,
  sides,
  kader,
  rules,
  eigentor,
  closed,
  callout,
  spielPage,
}: {
  title: PageTitle;
  /** What befell the match, as every match block draws it. */
  chip?: ChipProps;
  /** When and where the match was played, under the title. */
  lead: Copy;
  record: EditorRecord<BerichtValues, number | null>;
  save: (sent: EditorSave<BerichtValues, number | null>) => Promise<ActionAnswer<number>>;
  phase: FLSaisonPhase;
  elfmeterschiessenInGruppenphase: boolean;
  sides: Readonly<Record<FLSpielSide, Side>>;
  /** Each side's pupils to pick from, its squad's and any a stored row names beside them, each by number and name. */
  kader: Readonly<Record<FLSpielSide, readonly Option[]>>;
  rules: BoxRules;
  /** An own goal's toggle, the server catalogue's word for it. */
  eigentor: Copy;
  /** Why the report is read-only: its season has finished, and the write refuses it. */
  closed?: Copy;
  /** Where the referee turns when the match goes wrong on its day. */
  callout?: CalloutProps;
  /** The match's public page, where the public may read its season: the strip's way there. */
  spielPage?: Route;
}) {
  const editor = useEditor(record, save, { countOf: changesIn });
  const { draft, set } = editor;

  const sonderereignis = draft.sonderereignis === "" ? null : (draft.sonderereignis as FLSonderereignis);
  const noShow = isNoShow(sonderereignis);
  const tore = counted(draft.scorers);
  const elfmeterschiessen =
    !noShow && admitsElfmeterschiessen(phase, elfmeterschiessenInGruppenphase, { tore: tore.team1 }, { tore: tore.team2 }, sonderereignis);
  const elfmeterschiessenTyped = draft.elfmeterschiessen1 !== "" || draft.elfmeterschiessen2 !== "";

  /** What the counted goals decide, after a shoot-out with its goals added; nothing while a shoot-out figure is missing. */
  const outcome = (): ScoreOutcome | null => {
    if (elfmeterschiessen && (draft.elfmeterschiessen1 === "" || draft.elfmeterschiessen2 === "")) return null;
    const added = elfmeterschiessen ? { team1: Number(draft.elfmeterschiessen1), team2: Number(draft.elfmeterschiessen2) } : null;
    return scoreOutcome(tore, added, [sides.team1.name, sides.team2.name]);
  };

  // A side drawn as its club's Kürzel is heard by the club's name.
  const choices = (["team1", "team2"] as const).map((id) => {
    const { plaque, name } = sides[id];
    return plaque === null ? { id, label: name } : { id, label: plaque, spoken: name };
  });
  const sonderereignisse: Option[] = [
    { id: "", label: SPIEL.sonderereignis.none },
    { id: "nichtantreten_team1", label: COPY.spielplan.sonderereignis.nichtantreten(sides.team1.name) },
    { id: "nichtantreten_team2", label: COPY.spielplan.sonderereignis.nichtantreten(sides.team2.name) },
    { id: "abgebrochen", label: SPIEL.sonderereignis.abgebrochen },
  ];

  /** A row's side, the player's own club even on an own goal: choosing another club empties its player, who plays for it. */
  const sideCell: Cells["lead"] = {
    field: "side",
    label: WORDS.spielerTeam,
    control: ({ row, name, label, change }) => (
      <Segmented
        label={label}
        name={name}
        choices={choices}
        value={row.side}
        onChange={(side) => change({ side, spieler_id: null })}
      />
    ),
  };
  const minuteCell: Cells["figure"] = {
    field: "minute",
    label: SPIEL.minute,
    control: ({ row, name, label, change }) => (
      <TextField
        label={label}
        name={name}
        holds={5}
        kind="minute"
        unit={MINUTE_UNIT}
        value={row.minute}
        onChange={(typed) => change({ minute: typed })}
      />
    ),
  };
  const spielerCell = (unknown: (spielerId: string | null) => readonly Option[]): Cells["main"] => ({
    field: "spieler_id",
    label: COPY.shared.spieler,
    control: ({ row, name, label, change }) => (
      <ComboBox
        label={label}
        name={name}
        options={row.side === null ? [] : [...unknown(row.spieler_id), ...kader[row.side]]}
        plural={COPY.shared.spieler}
        value={row.spieler_id}
        onChange={(spielerId) => change({ spieler_id: spielerId })}
      />
    ),
  });

  const goalNoun = SPIEL.goal;
  const cardNoun = WORDS.card;

  return (
    <EditorPage
      title={title}
      chip={chip}
      lead={lead}
      editor={editor}
      rules={rules}
      requiredOf={(values) => requiredOf({ ...values, scorers: draft.scorers, sonderereignis }, phase, elfmeterschiessenInGruppenphase)}
      closed={closed}
      callout={callout}
      {...(spielPage === undefined ? {} : { link: { href: spielPage, label: COPY.shared.toSpiel } })}
      sections={[
        {
          id: "ergebnis",
          title: SPIEL.ergebnis,
          fields: (
            <>
              {!noShow && (
                <ScoreRows
                  sides={[sides.team1, sides.team2]}
                  tore={{ label: COPY.shared.tore, counted: [tore.team1, tore.team2] }}
                  // A knockout match's may stay empty, the report then proposing no winner.
                  elfmeterschiessen={
                    elfmeterschiessen
                      ? {
                          label: SPIEL.elfmeterschiessen,
                          head: COPY.shared.afterElfmeterschiessen,
                          names: ["elfmeterschiessen1", "elfmeterschiessen2"],
                          values: [draft.elfmeterschiessen1, draft.elfmeterschiessen2],
                          onChange: (side, value) => set(side === 0 ? "elfmeterschiessen1" : "elfmeterschiessen2", value),
                        }
                      : null
                  }
                  outcome={outcome()}
                  {...(phase !== "gruppenphase" && elfmeterschiessen && !elfmeterschiessenTyped
                    ? { consequence: SPIEL.elfmeterschiessenMissing }
                    : {})}
                />
              )}
              {!noShow && <SectionRule />}
              <Select
                label={SPIEL.sonderereignis.label}
                name="sonderereignis"
                options={sonderereignisse}
                value={draft.sonderereignis}
                // A no-show's result is the league's award, which no goal decides.
                {...(noShow ? { description: SPIEL.bySonderereignis } : {})}
                // „Keines“ is the entry `""`, a chosen key: only `null`, no entry at all, is dropped.
                onChange={(id) => {
                  if (id !== null) set("sonderereignis", id);
                }}
              />
            </>
          ),
        },
        {
          id: "tore",
          block: (
            <Section
              title={COPY.shared.tore}
              list={
                <RecordRows<Goal>
                  label={COPY.shared.tore}
                  name="scorers"
                  rows={draft.scorers}
                  onChange={(rows) => set("scorers", rows)}
                  blank={{ side: null, spieler_id: null, minute: "", eigentor: false }}
                  rowLabel={(number) => WORDS.numbered(goalNoun, number)}
                  add={COPY.shared.withObject(goalNoun, "enter")}
                  remove={COPY.shared.withObject(goalNoun, "remove")}
                  // A no-show takes no goal; rows entered before it was chosen stay, to be removed, and the send refuses them.
                  {...(noShow ? { locked: COPY.shared.field.without(COPY.shared.tore) } : {})}
                  cells={{
                    lead: sideCell,
                    figure: minuteCell,
                    main: spielerCell(unknownScorer),
                    beside: {
                      field: "eigentor",
                      label: eigentor,
                      control: ({ row, name, label, change }) => (
                        <Checkbox
                          label={label}
                          name={name}
                          isSelected={row.eigentor}
                          onChange={(own) => change({ eigentor: own })}
                        />
                      ),
                    },
                  }}
                />
              }
            />
          ),
        },
        {
          id: "cards",
          block: (
            <Section
              title={WORDS.cards}
              list={
                <RecordRows<Card>
                  label={WORDS.cards}
                  name="cards"
                  rows={draft.cards}
                  onChange={(rows) => set("cards", rows)}
                  blank={{ side: null, spieler_id: null, minute: "", colour: null }}
                  rowLabel={(number) => WORDS.numbered(cardNoun, number)}
                  add={COPY.shared.withObject(cardNoun, "enter")}
                  remove={COPY.shared.withObject(cardNoun, "remove")}
                  cells={{
                    lead: sideCell,
                    figure: minuteCell,
                    main: spielerCell(unknownCarded),
                    // The goals' „Eigentor“ room, so a card's player field ends where a goal's does.
                    room: eigentor,
                    below: {
                      field: "colour",
                      label: cardNoun,
                      control: ({ row, name, label, change }) => (
                        <Segmented
                          label={label}
                          labelHidden
                          name={name}
                          choices={COLOURS}
                          value={row.colour}
                          onChange={(colour) => change({ colour })}
                        />
                      ),
                    },
                  }}
                />
              }
            />
          ),
        },
        {
          id: "remarks",
          title: COPY.spielplan.remarks,
          fields: (
            <TextField
              label={COPY.spielplan.remarks}
              labelHidden
              name="remarks"
              kind="paragraph"
              // How to write the remarks, which a finished season's form takes none of.
              {...(closed === undefined ? { description: COPY.shared.noNames } : {})}
              value={draft.remarks}
              onChange={(remarks) => set("remarks", remarks)}
            />
          ),
        },
      ]}
    />
  );
}
