"use client";

import { useEffect, useId, useRef, useState } from "react";

import { PUBLIC_COPY } from "@/core/copy/public";
import { COPY } from "@/core/copy/shared";
import { BEWERBUNG_MIN_AGE } from "@/features/bewerbungen/constants";
import { KONTAKT_SEATS } from "@/features/teams/team";
import { trikotFarbeOptions } from "@/features/teams/trikotFarbeOptions";
import { AddressFields } from "@/kit/AddressFields";
import { ComboBox } from "@/kit/ComboBox";
import { EinwilligungLine } from "@/kit/EinwilligungLine";
import { FieldGroup } from "@/kit/FieldGroup";
import { Section } from "@/kit/Section";
import { Select } from "@/kit/Select";
import { Switch } from "@/kit/Switch";
import { TextField } from "@/kit/TextField";
import { useUnsavedChangesWarning } from "@/kit/useUnsavedChangesWarning";

import type { FLBewerbungSchuleOption, FLKontaktSeat, FLSchulform, FLTrikotFarbe } from "@/core/generated/client/types";
import type { Option } from "@/kit/OptionList";
import type { Ref } from "react";

const { team, shared } = COPY;
const { bewerbung } = PUBLIC_COPY;

const SCHULFORMEN = Object.keys(team.schulformOption) as FLSchulform[];

/** What a typed box takes, so its text outlasts its box's going, as a seat a press covers or a switch folds away. */
type Box = (name: string) => { name: string; defaultValue?: string; onChange: (value: string) => void };

function NewSchool({ box, teamName }: { box: Box; teamName: Ref<HTMLInputElement> }) {
  const schulform = box("schule.schulform");
  return (
    <>
      <TextField
        ref={teamName}
        {...box("schule.team_name")}
        label={team.teamName}
        description={bewerbung.teamNameDescription}
        kind="text"
      />
      <TextField
        {...box("schule.full_name")}
        label={team.fullName}
        kind="text"
      />
      <Select
        label={team.schulform}
        name={schulform.name}
        defaultValue={schulform.defaultValue}
        onChange={(value) => schulform.onChange(value ?? "")}
        options={SCHULFORMEN.map((id) => ({ id, label: team.schulformOption[id] }))}
      />
      <FieldGroup name={COPY.shared.address.title}>
        <AddressFields
          box={(field) => box(`schule.address.${field}`)}
          streetDescription={bewerbung.addressPublic}
        />
      </FieldGroup>
      <TextField
        {...box("schule.website_url")}
        label={team.website}
        kind="url"
      />
    </>
  );
}

/** The age floor stands under the first box, so a reader meets it before naming anybody. */
function SeatBoxes({ seat, box }: { seat: FLKontaktSeat; box: Box }) {
  const path = (name: string) => box(`kontakte.${seat}.${name}`);
  return (
    <>
      <TextField
        {...path("first_name")}
        label={shared.firstName}
        description={shared.ageFloor(BEWERBUNG_MIN_AGE)}
        kind="text"
      />
      <TextField
        {...path("last_name")}
        label={shared.lastName}
        kind="text"
      />
      <TextField
        {...path("email")}
        label={COPY.shared.emailAddress}
        description={bewerbung.ownAddress}
        kind="email"
      />
      <TextField
        {...path("phone")}
        label={COPY.shared.facts.phone}
        kind="tel"
      />
    </>
  );
}

export function BewerbungFields({ schulen, taken }: { schulen: readonly FLBewerbungSchuleOption[]; taken: readonly FLTrikotFarbe[] }) {
  const [hasTyped, setHasTyped] = useState(false);
  const [switchedOn, setSwitchedOn] = useState(false);
  // The picker's pick, held here because the picker shows none while the switch is on and gives it back once it is off.
  const [picked, setPicked] = useState<string | null>(null);
  const [trainerAlso, setTrainerAlso] = useState("");
  // Written as it is typed and read when a box comes back, so no render follows a keystroke.
  const [typed] = useState(() => new Map<string, string>());
  const coveredLine = useId();
  const teamName = useRef<HTMLInputElement>(null);
  const isEntryPressed = useRef(false);

  // The school box's last entry turns the switch on, which disables the box holding the focus, so the new school's team
  // name takes it rather than the document.
  useEffect(() => {
    if (!switchedOn || !isEntryPressed.current) return;
    isEntryPressed.current = false;
    teamName.current?.focus();
  }, [switchedOn]);

  // A long form, entered once by somebody who has it saved nowhere else; the answer replaces the form, ending the warning.
  useUnsavedChangesWarning(hasTyped);

  const box: Box = (name) => ({
    name,
    defaultValue: typed.get(name),
    onChange: (value) => {
      typed.set(name, value);
      setHasTyped(true);
    },
  });

  const isListed = schulen.length > 0;
  const isNewSchool = switchedOn || !isListed;
  const schools: Option[] = schulen.map(({ id, name }) => ({ id, label: { record: name } }));

  return (
    <>
      <Section title={COPY.shared.facts.school}>
        {isListed && (
          <>
            {/* Drawn while the switch is on, so the switch never moves under the finger, but dimmed and posting no name,
                so its lane's rule requires it only while it is the answer. */}
            <ComboBox
              // A box of its own on each side of the switch, so a „Pflichtfeld“ goes with the answer that asked for it.
              key={switchedOn ? "off" : "on"}
              label={COPY.shared.facts.school}
              name={switchedOn ? undefined : "team_id"}
              isDisabled={switchedOn}
              options={schools}
              // The switch's own words as the list's last entry, so a school the search misses is one press from its boxes.
              create={{
                label: bewerbung.schoolNotListed,
                onCreate: (name) => {
                  if (name !== "") box("schule.team_name").onChange(name);
                  isEntryPressed.current = true;
                  setSwitchedOn(true);
                },
              }}
              value={switchedOn ? null : picked}
              onChange={setPicked}
            />
            <Switch
              label={bewerbung.schoolNotListed}
              isSelected={switchedOn}
              onChange={setSwitchedOn}
            />
          </>
        )}
        {isNewSchool && (
          <NewSchool
            box={box}
            teamName={teamName}
          />
        )}
        <TextField
          {...box("stufengroesse")}
          label={team.stufengroesse}
          description={bewerbung.stufengroesseDescription}
          holds={5}
          kind="digits"
        />
      </Section>

      {KONTAKT_SEATS.map((seat) => (
        <Section
          key={seat}
          isGroup
          title={team.seatName[seat]}
          description={bewerbung.seatDuty[seat]}>
          {seat === trainerAlso ? (
            <EinwilligungLine
              id={coveredLine}
              line={[bewerbung.seatCovered]}
            />
          ) : (
            <SeatBoxes
              seat={seat}
              box={box}
            />
          )}
          {seat === "trainer" && (
            <Select
              label={team.trainerAlso.label}
              name="kontakte.trainer_is_also"
              value={trainerAlso}
              onChange={(value) => setTrainerAlso(value ?? "")}
              options={[
                { id: "", label: team.trainerAlso.none },
                { id: "ansprechperson", label: team.seatName.ansprechperson },
                { id: "stellvertretung", label: team.seatName.stellvertretung },
              ]}
            />
          )}
        </Section>
      ))}

      <Section title={COPY.shared.facts.team}>
        <TextField
          {...box("trikot.existing_set")}
          label={team.trikotSet}
          description={bewerbung.trikotSetDescription}
          kind="text"
        />
        <Select
          label={team.wunschfarbe}
          name="trikot.wunschfarbe"
          onChange={() => setHasTyped(true)}
          options={trikotFarbeOptions(taken)}
        />
        <TextField
          {...box("kader.expected_size")}
          label={team.expectedKader}
          holds={5}
          kind="digits"
        />
        <TextField
          {...box("kader.good_spieler")}
          label={team.goodSpieler}
          description={bewerbung.goodSpielerDescription}
          holds={5}
          kind="digits"
        />
        <ComboBox
          label={team.wunschgegner}
          description={bewerbung.wunschgegnerDescription}
          name="wunschgegner"
          options={schools}
          free
        />
      </Section>
    </>
  );
}
