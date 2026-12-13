"use client";

import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { CardActRow } from "@/kit/Card";
import { DateField } from "@/kit/DateField";
import { EditorPage } from "@/kit/EditorPage";
import { Facts } from "@/kit/Facts";
import { MailRow } from "@/kit/MailRow";
import { Section } from "@/kit/Section";
import { SectionAct } from "@/kit/SectionAct";
import { Select } from "@/kit/Select";
import { TextField } from "@/kit/TextField";
import { useEditor } from "@/kit/useEditor";
import { usePasskeyTouch } from "@/kit/usePasskeyTouch";

import { saveSchiedsrichter } from "./saveSchiedsrichter";
import { reactivateSchiedsrichter, retireSchiedsrichter, sendSchiedsrichterLink } from "./schiedsrichterActs";

import type { BoxRules } from "@/core/boxRules";
import type { Copy } from "@/core/copy";
import type { CardActRowProps } from "@/kit/Card";
import type { ChipProps } from "@/kit/Chip";
import type { DangerAct } from "@/kit/EditorPage";
import type { Fact } from "@/kit/Facts";
import type { Option } from "@/kit/OptionList";
import type { PageTitle } from "@/kit/RailFrame";
import type { EditorRecord, EditorSave } from "@/kit/useEditor";
import type { SchiedsrichterValues } from "./schiedsrichterValues";

const WORDS = ADMIN_COPY.schiedsrichter;
const RETIRE_CONSEQUENCE = ADMIN_COPY.retireConsequence(WORDS.withArticle, COPY.page.spiele);
const FACTS = COPY.shared.facts;
const OBJECT = COPY.shared.schiedsrichter;

/**
 * How the address stands for this person: `fixed` once they have confirmed, when it keys their sign-in and only an
 * address change moves it; `asks` while they have not, when a corrected address is mailed a fresh link.
 */
type Address = "fixed" | "asks";

/** The person, their fee, their licence and how to reach them save together from the editor's bar, behind the passkey touch. */
export function SchiedsrichterEditor({
  title,
  chip,
  flag,
  record,
  teams,
  rules,
  address,
  seen,
  confirmation,
  asking,
  bookings,
  danger,
  holder,
}: {
  title: PageTitle;
  chip?: ChipProps;
  /** What the last confirmation mail met, after the state's chip where one stands. */
  flag?: ChipProps;
  record: EditorRecord<SchiedsrichterValues>;
  /** „Keines“, then every club still in the league and the referee's own retired one. */
  teams: readonly Option[];
  rules: BoxRules;
  address: Address;
  /** Who saw the licence and when, after a look; empty before one. */
  seen: readonly Fact[];
  confirmation: readonly Fact[];
  /** The person's entry waits on their answer, which offers the act mailing a fresh link. */
  asking: boolean;
  /** The matches still to come that book the person, each leading to its editor. */
  bookings: ReadonlyArray<CardActRowProps & { id: string }>;
  /** The danger box's one act: the retirement, locked while a booking stands, or the return of a retired referee. */
  danger: { kind: "retire"; locked?: Copy } | { kind: "reactivate" };
  /** The address the page was drawn for, the one account the save's passkey touch may answer for. */
  holder: string;
}) {
  const touched = usePasskeyTouch(true);
  // The save bar's press is the save's final one, so the dry run and then the touch are asked inside it, never for a
  // save of nothing, which the editor answers without calling the save.
  const editor = useEditor(
    record,
    touched((change: EditorSave<SchiedsrichterValues>, dryRun?: boolean) => saveSchiedsrichter({ ...change, holder }, dryRun), {
      dryRunFirst: true,
    }),
  );
  const { draft, set } = editor;

  const dangerAct: DangerAct =
    danger.kind === "reactivate"
      ? {
          name: COPY.shared.withObject(OBJECT, "reactivate"),
          confirm: {
            verb: "reactivate",
            subject: OBJECT,
            // Someone who has not answered is asked again as they return.
            mail:
              address === "asks" ? (
                <MailRow
                  kind="schiedsrichter_confirmation"
                  case="default"
                />
              ) : undefined,
            tone: "primary",
            onConfirm: () => reactivateSchiedsrichter({ id: record.id }),
          },
        }
      : {
          name: COPY.shared.withObject(OBJECT, "retire"),
          consequence: RETIRE_CONSEQUENCE,
          ...(danger.locked === undefined ? {} : { locked: danger.locked }),
          confirm: {
            verb: "retire",
            subject: OBJECT,
            consequence: RETIRE_CONSEQUENCE,
            tone: "danger",
            onConfirm: () => retireSchiedsrichter({ id: record.id }),
          },
        };

  return (
    <EditorPage
      title={title}
      chip={chip}
      flag={flag}
      editor={editor}
      rules={rules}
      locks={address === "fixed" ? ["confirmed"] : []}
      danger={{ title: ADMIN_COPY.retirement, acts: [dangerAct] }}
      sections={[
        {
          id: "schiedsrichter",
          title: OBJECT,
          fields: (
            <>
              {/* The names are the referee's own, given on their confirmation, which the save refuses before it. */}
              {address === "fixed" && (
                <>
                  <TextField
                    label={COPY.shared.firstName}
                    name="first_name"
                    kind="text"
                    value={draft.first_name}
                    onChange={(firstName) => set("first_name", firstName)}
                  />
                  <TextField
                    label={COPY.shared.lastName}
                    name="last_name"
                    kind="text"
                    value={draft.last_name}
                    onChange={(lastName) => set("last_name", lastName)}
                  />
                </>
              )}
              <Select
                label={FACTS.team}
                name="team_id"
                description={WORDS.teamDescription}
                options={teams}
                value={draft.team_id}
                onChange={(teamId) => set("team_id", teamId ?? "")}
              />
              <TextField
                label={COPY.shared.payment}
                name="default_payment"
                holds={5}
                kind="digits"
                unit={COPY.shared.unit.euro}
                value={draft.default_payment}
                onChange={(default_payment) => set("default_payment", default_payment)}
              />
            </>
          ),
        },
        {
          id: "schein",
          title: WORDS.schein,
          fields: (
            <>
              <DateField
                label={WORDS.scheinValidUntil}
                name="schein_expires_on"
                description={WORDS.scheinSeenLive}
                value={draft.schein_expires_on}
                onChange={(day) => set("schein_expires_on", day)}
              />
              {seen.length > 0 && <Facts facts={seen} />}
            </>
          ),
        },
        {
          id: "kontaktData",
          title: WORDS.kontaktData,
          fields: (
            <>
              {address === "fixed" ? (
                <TextField
                  label={COPY.shared.emailAddress}
                  name="email"
                  kind="email"
                  isLocked
                  value={draft.email}
                />
              ) : (
                <TextField
                  label={COPY.shared.emailAddress}
                  name="email"
                  kind="email"
                  value={draft.email}
                  onChange={(email) => set("email", email)}
                />
              )}
              <TextField
                label={FACTS.phone}
                name="phone"
                kind="tel"
                value={draft.phone}
                onChange={(phone) => set("phone", phone)}
              />
            </>
          ),
        },
        // Nothing to say before a first link has gone, as for a retired entry never asked.
        ...(confirmation.length === 0 && !asking
          ? []
          : [
              {
                id: "confirmation",
                title: WORDS.confirmation,
                fields: (
                  <>
                    {confirmation.length > 0 && <Facts facts={confirmation} />}
                    {asking && (
                      <SectionAct
                        acts={[
                          {
                            act: { verb: "send", object: COPY.shared.link },
                            done: COPY.shared.toast.linkSent,
                            run: () => sendSchiedsrichterLink({ id: record.id }),
                          },
                        ]}
                      />
                    )}
                  </>
                ),
              },
            ]),
        // Edge to edge in a box of its own, as a list of records is.
        ...(bookings.length === 0
          ? []
          : [
              {
                id: "bookings",
                block: (
                  <Section
                    title={COPY.page.spiele}
                    list={bookings.map(({ id, ...row }) => (
                      <CardActRow
                        key={id}
                        {...row}
                      />
                    ))}
                  />
                ),
              },
            ]),
      ]}
    />
  );
}
