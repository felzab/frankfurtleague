"use client";

import { useState } from "react";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { FLAustrittType } from "@/core/generated/client/types";
import { releaseKader } from "@/features/teams/kaderActs";
import { schulformOptions } from "@/features/teams/options";
import { SeatActs } from "@/features/teams/SeatActs";
import { AddressFields } from "@/kit/AddressFields";
import { CardActRow } from "@/kit/Card";
import { Segmented } from "@/kit/ChoiceButtons";
import { DateField } from "@/kit/DateField";
import { Dialog } from "@/kit/Dialog";
import { EditorPage } from "@/kit/EditorPage";
import { Facts } from "@/kit/Facts";
import { MailRow } from "@/kit/MailRow";
import { PressAct } from "@/kit/PressAct";
import { SeatRows } from "@/kit/SeatRows";
import { Section } from "@/kit/Section";
import { SectionAct } from "@/kit/SectionAct";
import { Select } from "@/kit/Select";
import { TextField } from "@/kit/TextField";
import { useEditor } from "@/kit/useEditor";

import { FormInvitationSection } from "./FormInvitationSection";
import { saveTeam } from "./saveTeam";
import { reactivateTeam, recordAustritt, releaseSpieler, retireTeam, sendSeatLink, writeSeat } from "./teamActs";

import type { BoxRules } from "@/core/boxRules";
import type { Copy, LockReason } from "@/core/copy";
import type { CalendarDay } from "@/core/format";
import type { CardActRowProps } from "@/kit/Card";
import type { ChipProps } from "@/kit/Chip";
import type { DangerAct, EditorPart, EditorSection } from "@/kit/EditorPage";
import type { Fact } from "@/kit/Facts";
import type { Option } from "@/kit/OptionList";
import type { PageTitle } from "@/kit/RailFrame";
import type { SeatRow } from "@/kit/SeatRows";
import type { EditorRecord } from "@/kit/useEditor";
import type { ReactElement } from "react";
import type { InvitationView } from "./FormInvitationSection";
import type { SeatTarget } from "./seats";
import type { TeamValues } from "./teamValues";

const WORDS = ADMIN_COPY.team;
const TEAM = COPY.shared.facts.team;
const RETIRE_CONSEQUENCE = ADMIN_COPY.retireConsequence(WORDS.withArticle, COPY.page.adminSaisons);

export type TeamRow = {
  saisonTitle: Copy;
  gruppen: readonly Option[];
  gruppeLocked: LockReason | null;
  /** The colours open to the club: every one but those another row of the season holds. */
  colours: readonly Option[];
  colourLocked: LockReason | null;
  austritt: readonly Fact[] | null;
  version: number;
  seats: ReadonlyArray<Omit<SeatRow, "acts"> & { target: SeatTarget }>;
  invitation: InvitationView;
  /** The squad's pupils who wait on the league's release, by their id, each leading to the pupil's own editor. */
  waiting: ReadonlyArray<CardActRowProps & { id: string }>;
  /** The club left the season, which only a replacement undoes. */
  departed?: true;
  /** What the exit's dialog opens on, entering one or correcting the one that stands. */
  austrittSetup: {
    stands: { type: FLAustrittType; reason: string; date: CalendarDay } | null;
    today: CalendarDay;
    /** The first day an exit entered now may take effect, once the season has begun. */
    earliest?: CalendarDay;
    /** Why no exit is entered yet. */
    locked?: Copy;
  };
};

/** The record of one club in one season, whose club, address and row of the season save together on one version. */
export function TeamEditor({
  team,
  saison,
  title,
  chip,
  closed,
  record,
  rules,
  seatRules,
  holder,
  logo,
  austrittRules,
  retirement,
  row,
}: {
  team: string;
  saison: string;
  title: PageTitle;
  chip?: ChipProps;
  /** The reason the page opens read-only. */
  closed?: Copy;
  record: EditorRecord<TeamValues>;
  rules: BoxRules;
  seatRules: BoxRules;
  /** The address the page was drawn for, which a seat's write behind the passkey touch posts. */
  holder: string;
  /** The club's standing logo and its removal, open on a closed page too, since the logo outlives the season. */
  logo: ReactElement;
  austrittRules: BoxRules;
  /** The danger box's league-wide act: the retiring, closed where a season holds the club, or the return. */
  retirement: { kind: "retire"; locked?: Copy } | { kind: "reactivate" };
  row: TeamRow | null;
}) {
  const editor = useEditor(record, (change) => saveTeam({ ...change, saison_id: saison }));
  const { draft, set } = editor;
  const [route, setRoute] = useState<string>(row?.austrittSetup.stands?.type ?? FLAustrittType.rueckzug);
  const [isCorrecting, setCorrecting] = useState(false);
  const isClosed = closed !== undefined;
  const departed = row?.departed === true;

  const austrittForm = ({ version, austrittSetup: { stands, today, earliest } }: TeamRow) => ({
    run: recordAustritt,
    rules: austrittRules,
    carry: { team_id: team, saison_id: saison, version: String(version) },
    children: (
      <>
        <Segmented
          label={ADMIN_COPY.kind}
          name="type"
          choices={[
            { id: FLAustrittType.rueckzug, label: COPY.shared.austritt.rueckzug.label },
            { id: FLAustrittType.disqualifikation, label: COPY.shared.austritt.disqualifikation.label },
          ]}
          value={route}
          onChange={setRoute}
        />
        <TextField
          label={COPY.shared.reason}
          name="reason"
          kind="paragraph"
          description={COPY.shared.noNames}
          defaultValue={stands?.reason}
        />
        <DateField
          label={WORDS.austrittFrom}
          name="date"
          defaultValue={stands?.date ?? today}
          {...(stands === null ? { minValue: earliest, consequence: WORDS.austrittLine } : {})}
        />
      </>
    ),
  });

  const teamBox: EditorSection = {
    id: "team",
    title: TEAM,
    fields: (
      <>
        <TextField
          label={COPY.shared.name}
          name="name"
          kind="text"
          {...(draft.name === record.values.name ? {} : { consequence: WORDS.renameReach })}
          value={draft.name}
          onChange={(name) => set("name", name)}
        />
        <TextField
          label={COPY.team.shorthand}
          name="shorthand"
          holds={5}
          kind="text"
          {...(draft.shorthand === record.values.shorthand ? {} : { consequence: WORDS.renameReach })}
          value={draft.shorthand}
          onChange={(shorthand) => set("shorthand", shorthand)}
        />
        <TextField
          label={COPY.team.fullName}
          name="full_name"
          kind="text"
          value={draft.full_name}
          onChange={(fullName) => set("full_name", fullName)}
        />
        <Select
          label={COPY.team.schulform}
          name="schulform"
          options={schulformOptions()}
          value={draft.schulform}
          onChange={(schulform) => set("schulform", schulform ?? "")}
        />
        <TextField
          label={COPY.team.website}
          name="website_url"
          kind="url"
          value={draft.website_url}
          onChange={(website) => set("website_url", website)}
        />
        <TextField
          label={WORDS.description}
          name="description"
          kind="paragraph"
          description={ADMIN_COPY.publicOnTeamPage}
          value={draft.description}
          onChange={(description) => set("description", description)}
        />
      </>
    ),
  };

  const adresse: EditorSection = {
    id: "adresse",
    title: COPY.shared.address.title,
    fields: <AddressFields draft={{ values: draft, set }} />,
  };

  const saisonBoxes: EditorPart[] =
    row === null
      ? []
      : [
          {
            id: "saison",
            title: row.saisonTitle,
            fields: (
              <>
                <Select
                  label={COPY.team.gruppe}
                  name="gruppe"
                  isLocked={row.gruppeLocked !== null}
                  options={row.gruppen}
                  value={draft.gruppe}
                  onChange={(gruppe) => set("gruppe", gruppe ?? record.values.gruppe)}
                />
                <Select
                  label={COPY.team.trikotFarbe}
                  name="trikot_farbe"
                  isLocked={row.colourLocked !== null}
                  options={row.colours}
                  value={draft.trikot_farbe}
                  onChange={(colour) => set("trikot_farbe", colour ?? "")}
                />
              </>
            ),
          },
          ...(row.austritt === null
            ? []
            : [
                {
                  id: "austritt",
                  title: WORDS.austritt,
                  fields: (
                    <>
                      <Facts facts={row.austritt} />
                      {!isClosed && (
                        <>
                          <SectionAct acts={[{ label: COPY.shared.verb.edit, press: () => setCorrecting(true) }]} />
                          <Dialog
                            title={COPY.shared.withObject(WORDS.austritt, "edit")}
                            act={{ verb: "save" }}
                            open={{ isOpen: isCorrecting, onOpenChange: setCorrecting }}
                            consequence={WORDS.austrittCorrectionTells}
                            {...austrittForm(row)}
                          />
                        </>
                      )}
                    </>
                  ),
                },
              ]),
          {
            id: "kontakte",
            title: COPY.team.kontakte,
            fields: (
              <SeatRows
                label={COPY.team.kontakte}
                rows={row.seats.map(({ target, ...seat }) => {
                  /* A finished season's seats are its record, and a club that left takes no person or link again since an
                     exit is never lifted, so neither offers a seat act. */
                  if (isClosed || departed) return seat;
                  const link = target.asks ? { send: sendSeatLink, seat: { team_id: team, saison_id: saison, seat: target.seat } } : null;
                  return {
                    ...seat,
                    acts: (
                      <SeatActs
                        seats={target.seats}
                        person={target.person}
                        rules={seatRules}
                        write={writeSeat}
                        carry={{ team_id: team, saison_id: saison, seat: target.seat, version: String(row.version) }}
                        holder={holder}
                        link={link}
                        mail="kontakt_confirmation">
                        {target.seat === "trainer" && (
                          <Select
                            label={COPY.team.trainerAlso.label}
                            name="trainer_is_also"
                            options={[
                              { id: "", label: COPY.team.trainerAlso.none },
                              { id: "ansprechperson", label: COPY.team.seatName.ansprechperson },
                              { id: "stellvertretung", label: COPY.team.seatName.stellvertretung },
                            ]}
                            defaultValue={target.trainerAlso ?? ""}
                          />
                        )}
                      </SeatActs>
                    ),
                  };
                })}
              />
            ),
          },
          {
            id: "registrierungLink",
            title: WORDS.registrierungLink,
            fields:
              isClosed || departed ? (
                <Facts facts={row.invitation.facts} />
              ) : (
                <FormInvitationSection
                  team={team}
                  saison={saison}
                  view={row.invitation}
                />
              ),
          },
          // A finished season's squad is its record, and a club that left takes no release.
          ...(isClosed || departed || row.waiting.length === 0
            ? []
            : [
                {
                  id: "kader",
                  block: (
                    <Section
                      title={COPY.shared.kader}
                      list={row.waiting.map(({ id, ...pupil }) => (
                        <CardActRow
                          key={id}
                          {...pupil}
                          acts={
                            <PressAct
                              act={{ verb: "release" }}
                              run={releaseSpieler}
                              payload={{ spieler_id: id, saison_id: saison }}
                            />
                          }
                        />
                      ))}>
                      <SectionAct
                        acts={[
                          {
                            act: { verb: "release", object: COPY.shared.kader },
                            run: () => releaseKader({ team_id: team, saison_id: saison }),
                          },
                        ]}
                      />
                    </Section>
                  ),
                },
              ]),
        ];

  const austrittAct: DangerAct | null =
    row === null || departed || isClosed
      ? null
      : {
          name: WORDS.austrittAct,
          consequence: WORDS.austrittConsequence,
          ...(row.austrittSetup.locked === undefined ? {} : { locked: row.austrittSetup.locked }),
          dialog: {
            title: WORDS.austrittAct,
            act: { verb: "enter" },
            tone: "danger",
            ...austrittForm(row),
            consequence: WORDS.austrittConsequence,
            mail: (
              <MailRow
                kind="austritt_notice"
                case="default"
              />
            ),
          },
        };

  const retirementAct: DangerAct =
    retirement.kind === "reactivate"
      ? {
          name: COPY.shared.withObject(TEAM, "reactivate"),
          confirm: {
            verb: "reactivate",
            subject: TEAM,
            tone: "primary",
            onConfirm: () => reactivateTeam({ id: team }),
          },
        }
      : {
          name: COPY.shared.withObject(TEAM, "retire"),
          consequence: RETIRE_CONSEQUENCE,
          ...(retirement.locked === undefined ? {} : { locked: retirement.locked }),
          confirm: {
            verb: "retire",
            subject: TEAM,
            consequence: RETIRE_CONSEQUENCE,
            tone: "danger",
            onConfirm: () => retireTeam({ id: team }),
          },
        };

  const locks = row === null ? [] : [row.gruppeLocked, row.colourLocked].filter((reason) => reason !== null);

  return (
    <EditorPage
      title={title}
      chip={chip}
      editor={editor}
      rules={rules}
      {...(closed === undefined ? {} : { closed })}
      locks={locks}
      sections={[teamBox, { id: "logo", title: COPY.shared.logo, fields: logo }, adresse, ...saisonBoxes]}
      danger={{
        title: WORDS.dangerBox(austrittAct !== null, true),
        acts: austrittAct === null ? [retirementAct] : [austrittAct, retirementAct],
        outlivesClosed: true,
      }}
    />
  );
}
