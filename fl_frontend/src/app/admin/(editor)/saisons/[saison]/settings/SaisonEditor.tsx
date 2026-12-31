"use client";

import { startTransition, useState } from "react";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { dayAfter, dayBefore } from "@/core/dayArithmetic";
import { dayOf, formatDate, formatNumber } from "@/core/format";
import { FLSpielerStufe } from "@/core/generated/client/types";
import { TRIKOT_FARBEN } from "@/core/trikotFarben";
import { trikotOptions } from "@/features/teams/options";
import { SHORTHAND_LENGTH, trikotFarbeLabel } from "@/features/teams/team";
import { Callout } from "@/kit/Callout";
import { Checkbox } from "@/kit/Checkbox";
import { ToggleBoxes } from "@/kit/ChoiceButtons";
import { ComboBox } from "@/kit/ComboBox";
import { DateField } from "@/kit/DateField";
import { EditorPage } from "@/kit/EditorPage";
import { Facts } from "@/kit/Facts";
import { FieldGroup } from "@/kit/FieldGroup";
import { FieldRows } from "@/kit/FieldRows";
import { MailRow } from "@/kit/MailRow";
import { Section } from "@/kit/Section";
import { SectionAct } from "@/kit/SectionAct";
import { Select } from "@/kit/Select";
import { Switch } from "@/kit/Switch";
import { Table } from "@/kit/Table";
import { judgeOf, TextField } from "@/kit/TextField";
import { useEditor } from "@/kit/useEditor";

import { sendLockOf } from "../sendLock";
import { activateSaison, deleteSpielplan, drawSpielplan, replaceTeam, sendInvitations, swapGruppen } from "./saisonActs";
import { POINTS_DEFAULTS, POINTS_OF_KIND, requiredOf } from "./saisonValues";
import { saveSaison } from "./saveSaison";

import type { BoxRule, BoxRules } from "@/core/boxRules";
import type { Copy, LockReason } from "@/core/copy";
import type { CalendarDay } from "@/core/format";
import type { FLSpielplanShape, FLTrikotFarbe } from "@/core/generated/client/types";
import type { ChipProps } from "@/kit/Chip";
import type { DangerAct, EditorPart } from "@/kit/EditorPage";
import type { Option } from "@/kit/OptionList";
import type { PageTitle } from "@/kit/RailFrame";
import type { TableHead, TableRow } from "@/kit/Table";
import type { EditorRecord } from "@/kit/useEditor";
import type { SaisonValues } from "./saisonValues";

const WORDS = ADMIN_COPY.saison;
const SPIELPLAN = COPY.page.spielplan;
const TEAM = COPY.shared.facts.team;

const TIEBREAK: readonly Option[] = [
  { id: "tordifferenz", label: WORDS.tordifferenz },
  { id: "direkter_vergleich", label: WORDS.direkterVergleich },
];

const STUFEN = Object.values(FLSpielerStufe).map((stufe) => ({ id: stufe, label: { record: stufe } }));

type PointsBox =
  | "rules.points.win_points"
  | "rules.points.draw_points"
  | "rules.points.elfmeterschiessen_win_points"
  | "rules.points.elfmeterschiessen_loss_points"
  | "rules.points.loss_points";

export type SaisonTeam = { id: string; name: string; gruppe: string; trikotFarbe: FLTrikotFarbe | null; departed: boolean };

export type SaisonFacts = {
  /** The season's start has passed, which fixes its scoring, its seeding and its clubs. */
  begun: boolean;
  /** A match of it has taken place, which fixes its start. */
  takenPlace: boolean;
  isCurrent: boolean;
  /** The German day the page was drawn on, a registration end on or before it reading in the warn hue. */
  today: CalendarDay;
  /** `null` before the league's first season. */
  siteShows: string | null;
  /** Counted off the stored matchdays and fixtures, as the draw's writes judge them, and the fixtures holding a booking. */
  spielplan: { spieltage: number; spiele: number; booked: number; drawnOn: CalendarDay } | null;
  /** Why the draw and each danger act cannot run now, by the refusal its write would answer, which the read serves. */
  locked: { activate?: Copy; create?: Copy; undraw?: Copy };
};

export type SaisonLinks = { head: TableHead; rows: readonly TableRow[]; mailed: number };

const optionOf = (team: SaisonTeam): Option => ({
  id: team.id,
  label: COPY.shared.line([{ record: team.name }, COPY.shared.saisonPages.gruppe(team.gruppe)]),
});

/** The start locks both the swap and the replacement, and the editor's lock line says so once. */
type SaisonState = { begun: boolean };

function Swap({ saison, teams, begun }: { saison: string; teams: readonly SaisonTeam[] } & SaisonState) {
  const [first, setFirst] = useState<string | null>(null);
  const [second, setSecond] = useState<string | null>(null);
  const chosen = teams.find((team) => team.id === first);
  // A swap within one group exchanges nothing: the second club is one of another group.
  const partners = chosen === undefined ? teams : teams.filter((team) => team.gruppe !== chosen.gruppe);
  const partner = partners.find((team) => team.id === second);
  // Each club under the group it moves into, which the question shows only once both are chosen.
  const moves =
    chosen === undefined || partner === undefined
      ? []
      : [
          { label: WORDS.swapInto(partner.gruppe), value: { record: chosen.name } },
          { label: WORDS.swapInto(chosen.gruppe), value: { record: partner.name } },
        ];
  return (
    <SectionAct
      inputs={[first, second]}
      acts={[
        {
          act: { verb: "swap", object: WORDS.gruppen },
          // Locked from the start, which the editor's lock line says; until both clubs are chosen, with the reason.
          locked: begun || (first === null || second === null ? ADMIN_COPY.bothTeamsLocked : undefined),
          confirm: { verb: "swap", subject: WORDS.gruppen, facts: moves, tone: "primary" },
          run: async () => {
            if (first === null || second === null) return { ok: false };
            const answer = await swapGruppen({ saison_id: saison, team1_id: first, team2_id: second });
            // Emptied, since a second press on the same two would swap them back.
            if (answer.ok) {
              // An update after the `await` commits outside the question's transition unless it opens one of its own.
              startTransition(() => {
                setFirst(null);
                setSecond(null);
              });
            }
            return answer;
          },
        },
      ]}>
      <ComboBox
        label={COPY.shared.teamPair.team1}
        options={teams.map(optionOf)}
        plural={COPY.page.teams}
        isLocked={begun}
        value={first}
        onChange={(id) => {
          setFirst(id);
          setSecond(null);
        }}
      />
      <ComboBox
        label={COPY.shared.teamPair.team2}
        options={partners.map(optionOf)}
        plural={COPY.page.teams}
        isLocked={begun}
        value={second}
        onChange={setSecond}
      />
    </SectionAct>
  );
}

/**
 * Where an arrival is a complete application's school, the application's version, whether its school is new to the
 * league, and the colour it wished for.
 */
export type Incoming = {
  id: string;
  name: string;
  bewerbung: { version: number; newSchool: boolean; wish: FLTrikotFarbe } | null;
};

const arrivalOf = ({ id, bewerbung }: Incoming, shorthand: string, trikotFarbe: FLTrikotFarbe | null) =>
  bewerbung === null
    ? { incoming_team_id: id }
    : { bewerbung_id: id, version: bewerbung.version, trikot_farbe: trikotFarbe, ...(bewerbung.newSchool ? { shorthand } : {}) };

/** Why a new school's code cannot be sent yet, since the section holds no form to show a refusal on its box. */
function codeLock(code: string, rule: BoxRule): Copy | undefined {
  if (code.trim() === "") return ADMIN_COPY.shorthandLocked;
  const fault = judgeOf("text", true, rule)(code);
  return fault === null ? undefined : COPY.shared.line([COPY.team.shorthand, fault]);
}

function Replacement({
  saison,
  teams,
  incoming,
  codeRule,
  begun,
}: {
  saison: string;
  teams: readonly SaisonTeam[];
  incoming: readonly Incoming[];
  /** The new school's code box's rule, read on the server off the write's lane. */
  codeRule: BoxRule;
} & SaisonState) {
  const [out, setOut] = useState<string | null>(null);
  const [into, setInto] = useState<string | null>(null);
  const [shorthand, setShorthand] = useState("");
  // Unset until the administrator picks, null being the pick of none.
  const [picked, setPicked] = useState<FLTrikotFarbe | null>();
  const leaving = teams.find((team) => team.id === out);
  const arriving = incoming.find((team) => team.id === into);
  const wish = arriving?.bewerbung?.wish;
  // The outgoing row's colour leaves with it, free for the arrival.
  const taken = teams.flatMap(({ id, trikotFarbe }) => (id === out || trikotFarbe === null ? [] : [trikotFarbe]));
  // The wish until a pick, as the acceptance proposes it, where no other row holds it.
  const trikotFarbe = picked !== undefined ? picked : wish === undefined || taken.includes(wish) ? null : wish;
  const consequence =
    leaving === undefined || arriving === undefined
      ? undefined
      : WORDS.replaceConsequence({ record: arriving.name }, { record: leaving.name }, leaving.gruppe);
  return (
    <SectionAct
      inputs={[out, into, shorthand, trikotFarbe]}
      acts={[
        {
          act: { verb: "replace", object: TEAM },
          locked:
            begun ||
            (consequence === undefined
              ? ADMIN_COPY.bothTeamsLocked
              : arriving?.bewerbung?.newSchool === true
                ? codeLock(shorthand, codeRule)
                : undefined),
          // Asked only once both clubs are chosen and a new school's code is typed, the button locked with its reason until then.
          confirm: { verb: "replace", subject: TEAM, consequence: consequence ?? COPY.shared.noValue, tone: "primary" },
          run: async () => {
            if (out === null || arriving === undefined) return { ok: false };
            const answer = await replaceTeam({ saison_id: saison, team_id: out, ...arrivalOf(arriving, shorthand, trikotFarbe) });
            // The code's box stands outside the question, so its question names the taken code.
            return !answer.ok && answer.kinds?.shorthand === "duplicate_key"
              ? { ...answer, reason: ADMIN_COPY.bewerbung.shorthandTaken }
              : answer;
          },
        },
      ]}>
      <ComboBox
        label={WORDS.outgoing}
        options={teams.map(optionOf)}
        plural={COPY.page.teams}
        isLocked={begun}
        value={out}
        onChange={(id) => {
          setOut(id);
          setPicked(undefined);
        }}
      />
      <ComboBox
        label={WORDS.incoming}
        options={incoming.map((team) => ({
          id: team.id,
          label: team.bewerbung === null ? { record: team.name } : COPY.shared.line([{ record: team.name }, COPY.shared.bewerbung]),
        }))}
        plural={COPY.page.teams}
        isLocked={begun}
        value={into}
        onChange={(id) => {
          setInto(id);
          setPicked(undefined);
        }}
        consequence={consequence}
      />
      {wish !== undefined && (
        <Select
          label={COPY.team.trikotFarbe}
          options={trikotOptions(taken)}
          isLocked={begun}
          value={trikotFarbe ?? ""}
          onChange={(id) => setPicked(TRIKOT_FARBEN.find(({ value }) => value === id)?.value ?? null)}
          description={ADMIN_COPY.bewerbung.wish(trikotFarbeLabel(wish))}
        />
      )}
      {arriving?.bewerbung?.newSchool === true && (
        <FieldGroup name={ADMIN_COPY.newSchool}>
          <TextField
            label={COPY.team.shorthand}
            holds={5}
            kind="text"
            isLocked={begun}
            description={COPY.team.shorthandDescription(SHORTHAND_LENGTH)}
            value={shorthand}
            onChange={setShorthand}
          />
          <Callout
            tone="info"
            text={ADMIN_COPY.addressPublicOnZusage}
          />
        </FieldGroup>
      )}
    </SectionAct>
  );
}

export function SaisonEditor({
  saison,
  title,
  chip,
  record,
  rules,
  facts,
  shapes,
  teams,
  incoming,
  codeRule,
  links,
  holder,
  closed,
}: {
  saison: string;
  title: PageTitle;
  chip: ChipProps;
  record: EditorRecord<SaisonValues>;
  /** Read on the server, where the save's lane is. */
  rules: BoxRules;
  facts: SaisonFacts;
  /** Every shape the draw admits, which the qualifiers are offered from. */
  shapes: readonly FLSpielplanShape[];
  teams: readonly SaisonTeam[];
  incoming: readonly Incoming[];
  codeRule: BoxRule;
  links: SaisonLinks;
  /** The address the page was drawn for, which an act behind the passkey touch posts. */
  holder: string;
  /** Why the season is closed read-only: it has finished. */
  closed?: Copy;
}) {
  const editor = useEditor(record, saveSaison);
  const { draft, set } = editor;
  const isClosed = closed !== undefined;
  const drawn = facts.spielplan !== null;
  const registrierungEnd = record.values["registrierung.end"];

  // The qualifiers per group the typed counts admit, as the draw judges them; the stored count stays listed, so the
  // box never empties under its value.
  const offered = shapes
    .filter(
      (shape) =>
        String(shape.number_of_gruppen) === draft["rules.number_of_gruppen"] &&
        String(shape.teams_per_gruppe) === draft["rules.teams_per_gruppe"],
    )
    .map((shape) => String(shape.qualifiers_per_gruppe));
  const qualifiers = [...new Set([...offered, draft["rules.qualifiers_per_gruppe"]])]
    .filter((value) => value !== "")
    .toSorted((one, other) => Number(one) - Number(other))
    .map((value): Option => ({ id: value, label: { record: value } }));

  const of = { saison_id: saison, holder };

  // What the boxes of the kind the switch hides held when it hid them, back once it shows them again. Meanwhile the
  // draft holds them as stored, so a value typed into a box now hidden is no change and a save of nothing sends nothing.
  const [aside, setAside] = useState<Partial<Record<PointsBox, string>>>({});
  const showKind = (kind: SaisonValues["rules.points.kind"]) => {
    const hidden = POINTS_OF_KIND[kind === "unentschieden" ? "elfmeterschiessen" : "unentschieden"];
    setAside({ ...aside, ...Object.fromEntries(hidden.map((box) => [box, draft[box]])) });
    for (const box of hidden) set(box, record.values[box]);
    // A box never hidden this visit was never shown either, so the stored season holds no worth for it: its default.
    for (const box of POINTS_OF_KIND[kind]) set(box, aside[box] ?? POINTS_DEFAULTS[box]);
    set("rules.points.kind", kind);
  };

  // Keyed by its field, since the switch changes which boxes stand in the rows it reveals.
  const points = (box: PointsBox, label: Copy) => (
    <TextField
      key={box}
      label={label}
      name={box}
      holds={2}
      kind="digits"
      isLocked={facts.begun}
      value={draft[box]}
      onChange={(value) => set(box, value)}
    />
  );

  // Each field locks off the write's own refusal: the start fixes the scoring, the forfeit's goals, the qualifiers, the
  // swap and the replacement; a draw the three counts it was drawn from; a stored result the start date, which no match
  // holds before the start, so the start's reason covers it.
  const locks: LockReason[] = [...(facts.begun ? (["sinceStart"] as const) : []), ...(drawn ? (["bySpielplan"] as const) : [])];

  const spielplanCounts =
    facts.spielplan === null
      ? []
      : [
          { label: COPY.spielplan.spieltage, value: { record: formatNumber(facts.spielplan.spieltage) }, figures: true },
          { label: COPY.page.spiele, value: { record: formatNumber(facts.spielplan.spiele) }, figures: true },
        ];

  // Beside the counts, so nobody gives up a booking the question did not name.
  const deletedCounts =
    facts.spielplan === null || facts.spielplan.booked === 0
      ? spielplanCounts
      : [...spielplanCounts, { label: WORDS.spieleBooked, value: { record: formatNumber(facts.spielplan.booked) }, figures: true }];

  const siteSaisons = [
    { label: COPY.shared.facts.before, value: facts.siteShows === null ? COPY.shared.noValue : COPY.shared.saisonName(facts.siteShows) },
    { label: ADMIN_COPY.facts.fromNow, value: COPY.shared.saisonName(saison) },
  ];
  const sections: [EditorPart, ...EditorPart[]] = [
    {
      id: "period",
      title: ADMIN_COPY.dates.period,
      fields: (
        <FieldRows>
          <DateField
            label={ADMIN_COPY.dates.start}
            name="start_date"
            isLocked={facts.takenPlace}
            value={draft.start_date}
            onChange={(day) => set("start_date", day)}
            // The season's year, as the server judges a changed day; the stored one stands wherever it lies.
            {...(draft.start_date === record.values.start_date
              ? {}
              : { minValue: dayOf(`${saison}-01-01`), maxValue: dayOf(`${saison}-12-31`) })}
          />
          <DateField
            label={ADMIN_COPY.dates.end}
            name="end_date"
            value={draft.end_date}
            onChange={(day) => set("end_date", day)}
            // A span ending before it begins is refused here, before the write sees it.
            {...(draft.start_date === null ? {} : { minValue: draft.start_date })}
          />
        </FieldRows>
      ),
    },
    {
      id: "scoring",
      title: WORDS.scoring,
      // The start fixes the points, the forfeit's goals and the tiebreak.
      fields: (
        <>
          {/* The switch stands inside the group, above the boxes it reveals, so the group's name is read before them too. */}
          <FieldGroup name={COPY.shared.punkte}>
            <FieldRows>
              {points("rules.points.win_points", WORDS.winPoints)}
              {points("rules.points.loss_points", WORDS.lossPoints)}
            </FieldRows>
            <Switch
              label={WORDS.ohneUnentschieden}
              name="rules.points.kind"
              isLocked={facts.begun}
              isSelected={draft["rules.points.kind"] === "elfmeterschiessen"}
              onChange={(without) => showKind(without ? "elfmeterschiessen" : "unentschieden")}
            />
            {draft["rules.points.kind"] === "elfmeterschiessen" ? (
              <FieldRows revealed>
                {points("rules.points.elfmeterschiessen_win_points", COPY.spielplan.siegElfmeterschiessen)}
                {points("rules.points.elfmeterschiessen_loss_points", COPY.spielplan.niederlageElfmeterschiessen)}
              </FieldRows>
            ) : (
              <FieldRows revealed>{points("rules.points.draw_points", WORDS.drawPoints)}</FieldRows>
            )}
          </FieldGroup>
          <Select
            label={WORDS.tiebreak}
            name="rules.tiebreak_order"
            options={TIEBREAK}
            isLocked={facts.begun}
            value={draft["rules.tiebreak_order"]}
            onChange={(id) => {
              if (id !== null) set("rules.tiebreak_order", id);
            }}
          />
          {/* The goals a forfeit is scored with, named as one value: their own labels say no more than a score's. */}
          <FieldRows label={WORDS.forfeit}>
            <TextField
              label={WORDS.forfeitWinner}
              name="rules.forfeit_ergebnis.sieger_tore"
              holds={2}
              kind="digits"
              isLocked={facts.begun}
              value={draft["rules.forfeit_ergebnis.sieger_tore"]}
              onChange={(value) => set("rules.forfeit_ergebnis.sieger_tore", value)}
            />
            <TextField
              label={WORDS.forfeitLoser}
              name="rules.forfeit_ergebnis.verlierer_tore"
              holds={2}
              kind="digits"
              isLocked={facts.begun}
              value={draft["rules.forfeit_ergebnis.verlierer_tore"]}
              onChange={(value) => set("rules.forfeit_ergebnis.verlierer_tore", value)}
            />
          </FieldRows>
        </>
      ),
    },
    {
      id: "gruppen",
      title: WORDS.gruppenAndKoRunde,
      fields: (
        <FieldRows>
          <TextField
            label={WORDS.gruppen}
            name="rules.number_of_gruppen"
            holds={2}
            kind="digits"
            isLocked={drawn}
            value={draft["rules.number_of_gruppen"]}
            onChange={(value) => set("rules.number_of_gruppen", value)}
          />
          <TextField
            label={WORDS.teamsPerGruppe}
            name="rules.teams_per_gruppe"
            holds={2}
            kind="digits"
            isLocked={drawn}
            value={draft["rules.teams_per_gruppe"]}
            onChange={(value) => set("rules.teams_per_gruppe", value)}
          />
          {/* A count like the two above, offered as a choice because only the counts the draw admits are valid. */}
          <Select
            label={WORDS.qualifiers}
            name="rules.qualifiers_per_gruppe"
            holds={2}
            options={qualifiers}
            isLocked={facts.begun || drawn}
            value={draft["rules.qualifiers_per_gruppe"]}
            onChange={(id) => {
              if (id !== null) set("rules.qualifiers_per_gruppe", id);
            }}
          />
        </FieldRows>
      ),
    },
    {
      id: "kader",
      title: COPY.shared.kader,
      fields: (
        <>
          <TextField
            label={WORDS.maxKader}
            name="rules.max_kader_size"
            holds={2}
            kind="digits"
            value={draft["rules.max_kader_size"]}
            onChange={(value) => set("rules.max_kader_size", value)}
          />
          <ToggleBoxes
            label={WORDS.stufen}
            name="rules.allowed_stufen"
            choices={STUFEN}
            value={draft["rules.allowed_stufen"]}
            onChange={(ids) => set("rules.allowed_stufen", ids)}
          />
        </>
      ),
    },
    {
      id: "bewerbungsfenster",
      title: WORDS.bewerbungsfenster,
      fields: (
        <>
          <FieldRows>
            <DateField
              label={ADMIN_COPY.dates.start}
              name="bewerbung.start"
              value={draft["bewerbung.start"]}
              onChange={(day) => set("bewerbung.start", day)}
            />
            <DateField
              label={ADMIN_COPY.dates.end}
              name="bewerbung.end"
              value={draft["bewerbung.end"]}
              onChange={(day) => set("bewerbung.end", day)}
              // A span ending before it begins is refused here, before the write sees it.
              {...(draft["bewerbung.start"] === null ? {} : { minValue: draft["bewerbung.start"] })}
            />
          </FieldRows>
          <Checkbox
            label={WORDS.bewerbungPaused}
            name="bewerbungPaused"
            isSelected={draft.bewerbungPaused}
            onChange={(paused) => set("bewerbungPaused", paused)}
          />
        </>
      ),
    },
    {
      id: "registrierungsfenster",
      title: WORDS.registrierungsfenster,
      fields: (
        <>
          <DateField
            label={ADMIN_COPY.dates.end}
            name="registrierung.end"
            value={draft["registrierung.end"]}
            onChange={(day) => set("registrierung.end", day)}
            {...(draft.start_date === null ? {} : { maxValue: dayBefore(draft.start_date) })}
            // Days compare as their ISO text, so an end on or before today reads in the warn hue.
            consequence={
              draft["registrierung.end"] !== null && draft["registrierung.end"] <= facts.today
                ? WORDS.registrierungEndsToday(dayAfter(draft["registrierung.end"]))
                : undefined
            }
          />
          <Checkbox
            label={WORDS.registrierungPaused}
            name="registrierungPaused"
            isSelected={draft.registrierungPaused}
            onChange={(paused) => set("registrierungPaused", paused)}
          />
        </>
      ),
    },
    // A finished season never drawn holds nothing its box could show, its one act left out.
    ...(facts.spielplan === null && isClosed
      ? []
      : [
          {
            id: "spielplan",
            title: SPIELPLAN,
            fields:
              facts.spielplan === null ? (
                <SectionAct
                  acts={[
                    {
                      act: { verb: "create", object: SPIELPLAN },
                      locked: facts.locked.create,
                      run: () => drawSpielplan({ saison_id: saison }),
                    },
                  ]}
                />
              ) : (
                <Facts
                  facts={[
                    ...spielplanCounts,
                    {
                      label: COPY.shared.toast.done.create,
                      value: { record: formatDate(facts.spielplan.drawnOn) },
                      figures: true,
                    },
                  ]}
                />
              ),
          },
        ]),
    // The swap and the replacement run only before the start, which a played match fixes for good, so once one has taken
    // place, as on a finished season's page, both are acts the season can never run again and both boxes go.
    ...(isClosed || facts.takenPlace
      ? []
      : [
          {
            id: "gruppentausch",
            title: WORDS.gruppentausch,
            fields: (
              <Swap
                saison={saison}
                // A club that left keeps its group; the replacement takes it out.
                teams={teams.filter((team) => !team.departed)}
                begun={facts.begun}
              />
            ),
          },
          {
            id: "replacement",
            title: WORDS.replacement,
            fields: (
              <Replacement
                saison={saison}
                teams={teams}
                incoming={incoming}
                codeRule={codeRule}
                begun={facts.begun}
              />
            ),
          },
        ]),
    {
      id: "invitations",
      // Its own section, the table edge to edge in its box, so the table's width is the box's, which picks its form.
      block: (
        <Section
          title={WORDS.invitations}
          list={
            <Table
              {...links.head}
              label={WORDS.invitations}
              rows={links.rows}
              empty={{ kind: "none", plural: COPY.page.teams, glyph: "teams" }}
              bare
            />
          }>
          {isClosed ? undefined : (
            <SectionAct
              acts={[
                {
                  act: { verb: "send", object: WORDS.invitations },
                  // By the stored season, in whose first three states every link opens closed; else the press's own plan may
                  // reach nobody, every team passed over or already mailed.
                  locked:
                    sendLockOf({ end: registrierungEnd, isActive: facts.isCurrent, paused: record.values.registrierungPaused }) ??
                    (links.mailed === 0 ? WORDS.dispatchLocked : undefined),
                  confirm: {
                    verb: "send",
                    subject: WORDS.invitations,
                    consequence: WORDS.dispatchConsequence(links.mailed),
                    // The stored window, which a link opens within: the press is locked while a change stands unsaved.
                    facts: [
                      {
                        label: WORDS.registrierungsfenster,
                        value: registrierungEnd === null ? COPY.shared.noValue : COPY.shared.until(registrierungEnd),
                      },
                    ],
                    mail: (
                      <MailRow
                        kind="invitation"
                        case="default"
                      />
                    ),
                    tone: "primary",
                  },
                  run: () => sendInvitations({ saison_id: saison }),
                },
              ]}
            />
          )}
        </Section>
      ),
    },
    ...(isClosed || facts.isCurrent
      ? []
      : [
          {
            id: "activation",
            title: WORDS.activation,
            fields: (
              <SectionAct
                acts={[
                  {
                    act: { verb: "activate", object: COPY.shared.saisonName(saison) },
                    locked: facts.locked.activate,
                    confirm: {
                      verb: "activate",
                      subject: COPY.shared.saisonName(saison),
                      // Before the league's first season it closes nothing, so it says nothing.
                      ...(facts.siteShows === null ? {} : { consequence: WORDS.activateConsequence(facts.siteShows) }),
                      tone: "primary",
                    },
                    touch: true,
                    run: () => activateSaison(of),
                  },
                ]}>
                <Facts facts={siteSaisons} />
              </SectionAct>
            ),
          },
        ]),
  ];

  const danger: DangerAct[] = [
    ...(drawn
      ? [
          {
            name: COPY.shared.withObject(SPIELPLAN, "delete"),
            consequence: WORDS.deleteConsequence,
            locked: facts.locked.undraw,
            confirm: {
              verb: "delete",
              subject: SPIELPLAN,
              consequence: WORDS.deleteConsequence,
              facts: deletedCounts,
              tone: "danger",
              onConfirm: () => deleteSpielplan(of),
              touch: true,
            },
          } satisfies DangerAct,
        ]
      : []),
  ];

  return (
    <EditorPage
      title={title}
      chip={chip}
      editor={editor}
      rules={rules}
      // The application window is none or both of its days, so a day is asked for once the other holds one.
      requiredOf={requiredOf}
      closed={closed}
      locks={locks}
      sections={sections}
      danger={{ title: WORDS.spielplanDeletion, acts: danger }}
    />
  );
}
