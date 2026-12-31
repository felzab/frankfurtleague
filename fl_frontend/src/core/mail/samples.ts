import "server-only";

import { COPY } from "../copy/shared";

import type {
  FLGrantData,
  FLSpielEinteilungData,
  FLSpielMailAnsetzung,
  FLSpielMailAppointment,
  FLSpielRequestData,
  FLWithdrawalNoticeData,
} from "../generated/client/types";
import type { Role } from "../roles";
import type { DataPerKind, mailFor } from "./mailKinds";

type MailGroup = "saisonsAndSpiele" | "bewerbungen" | "teams" | "accessAndPrivacy";

/** The page showing a sample gives its own origin. */
type SampleHandout = Omit<Parameters<typeof mailFor>[2], "origin">;

interface MailCase<A extends keyof DataPerKind> extends SampleHandout {
  /** The case's word in the address, unique within its kind. */
  readonly key: string;
  /** Held to its own kind, since one member of the hand-out's union may carry two and its builder reads which. */
  readonly data: DataPerKind[A] & { readonly kind: A };
}

interface MailSample<A extends keyof DataPerKind> {
  readonly group: MailGroup;
  /** The Funktionen its recipients hold or ask for: a registering pupil is a Spieler here before any team admits them. */
  readonly roles: readonly Role["kind"][];
  readonly cases: readonly [MailCase<A>, ...MailCase<A>[]];
}

const TEAM = "[Teamname]";
const GEGNER = "[Gegner]";
const NAME = "[Name]";
const SAISON = "[Jahr]";
const REASON = "[Grund]";
const NOTE = "[Notiz]";
const TEAM_ID = "[Id]";

const ADDRESS = COPY.shared.field.exampleAddress;
/** A second address, masked as the backend masks the one a holder moves to. */
const MASKED_ADDRESS = "n•••@e•••.com";

const DEADLINE = "2030-03-08";
const SAISON_START = "2030-04-06";
const INSTANT = "2030-03-01T17:00:00Z";

const MAILED: SampleHandout = { token: null, secret: null };
/** The bare word, since a link's query would percent-encode brackets. */
const LINKED: SampleHandout = { ...MAILED, token: "Token" };

const ANSETZUNG: FLSpielMailAnsetzung = {
  date: "2030-03-15",
  time: "18:00:00",
  team1: TEAM,
  team2: GEGNER,
  spielort: "[Spielort]",
  spielort_note: "[Hinweise]",
};
const APPOINTMENT: FLSpielMailAppointment = { date: "2030-03-15", time: "18:00:00", team1: TEAM, team2: GEGNER };
const EARLIER_APPOINTMENT: FLSpielMailAppointment = { ...APPOINTMENT, date: "2030-03-13" };
const EARLIER_PAARUNG: FLSpielMailAppointment = { ...APPOINTMENT, team2: "[Bisheriger Gegner]" };

const REQUEST: Omit<FLSpielRequestData, "kind"> = {
  ansetzung: ANSETZUNG,
  asked_again: false,
  deadline: DEADLINE,
  kostenanteil_due_on: DEADLINE,
  kostenanteil_mietpreis: 40,
  kostenanteil_payment: 25,
  moved_from: null,
  reinstated: false,
  spielort_changed: false,
  saison_id: SAISON,
  spiel_nr: 35,
  team: TEAM,
  team_id: TEAM_ID,
};

const EINTEILUNG: FLSpielEinteilungData = {
  kind: "spiel_einteilung",
  ansetzung: ANSETZUNG,
  payment: 50,
  moved_from: null,
  reinstated: false,
  spielort_changed: false,
};

const WITHDRAWAL: FLWithdrawalNoticeData = {
  kind: "withdrawal_notice",
  name: NAME,
  as_schiedsrichter: false,
  seat: { team: TEAM, saison_id: SAISON },
  phone: COPY.shared.field.examplePhone,
  withdrawn: ["whatsapp", "website_media"],
  whatsapp_elsewhere: false,
  erased: false,
  withdrawn_on: "2030-03-01",
};

const GRANTED: FLGrantData = {
  kind: "grant",
  change: "granted",
  stage: "started",
  address: ADDRESS,
  new_address: null,
  effective_from: INSTANT,
  concerned: true,
  owner: false,
};
/** A holder's copy of the same start, the person concerned being someone else. */
const HELD: FLGrantData = { ...GRANTED, concerned: false };
const GRANT_ENDED: FLGrantData = { ...HELD, stage: "withdrawn", effective_from: null };

const EVERY_ROLE: readonly Role["kind"][] = ["kontakt", "schiedsrichter", "spieler", "administration"];

/** A sample of every mail the league sends, a kind's first case its usual one and no value a real club's or person's. */
export const MAIL_SAMPLES: { readonly [A in keyof DataPerKind]: MailSample<A> } = {
  spiel_request: {
    group: "saisonsAndSpiele",
    roles: ["kontakt"],
    cases: [
      { ...MAILED, key: "first", data: { ...REQUEST, kind: "spiel_request" } },
      {
        ...MAILED,
        key: "moved",
        data: { ...REQUEST, kind: "spiel_request", kostenanteil_payment: null, moved_from: EARLIER_APPOINTMENT, asked_again: true },
      },
      { ...MAILED, key: "new_paarung", data: { ...REQUEST, kind: "spiel_request", moved_from: EARLIER_PAARUNG, asked_again: true } },
      { ...MAILED, key: "reinstated", data: { ...REQUEST, kind: "spiel_request", reinstated: true, asked_again: true } },
    ],
  },
  spiel_reminder: {
    group: "saisonsAndSpiele",
    roles: ["kontakt"],
    cases: [{ ...MAILED, key: "default", data: { ...REQUEST, kind: "spiel_reminder" } }],
  },
  spiel_kostenanteil: {
    group: "saisonsAndSpiele",
    roles: ["kontakt"],
    cases: [
      {
        ...MAILED,
        key: "default",
        data: {
          kind: "spiel_kostenanteil",
          ansetzung: ANSETZUNG,
          spiel_nr: REQUEST.spiel_nr,
          team: TEAM,
          kostenanteil_mietpreis: REQUEST.kostenanteil_mietpreis,
          kostenanteil_payment: 25,
          kostenanteil_due_on: REQUEST.kostenanteil_due_on,
        },
      },
    ],
  },
  spiel_einteilung: {
    group: "saisonsAndSpiele",
    roles: ["schiedsrichter"],
    cases: [
      { ...MAILED, key: "first", data: EINTEILUNG },
      { ...MAILED, key: "moved", data: { ...EINTEILUNG, moved_from: EARLIER_APPOINTMENT } },
      { ...MAILED, key: "new_paarung", data: { ...EINTEILUNG, moved_from: EARLIER_PAARUNG } },
      { ...MAILED, key: "reinstated", data: { ...EINTEILUNG, reinstated: true } },
    ],
  },
  spiel_moved: {
    group: "saisonsAndSpiele",
    roles: ["kontakt", "schiedsrichter"],
    cases: [
      {
        ...MAILED,
        key: "moved",
        data: { kind: "spiel_moved", appointment: EARLIER_APPOINTMENT, moved_to: ANSETZUNG, spielort_changed: false, stays: true },
      },
      {
        ...MAILED,
        key: "moved_undated",
        data: { kind: "spiel_moved", appointment: APPOINTMENT, moved_to: null, spielort_changed: false, stays: true },
      },
      {
        ...MAILED,
        key: "new_paarung",
        data: { kind: "spiel_moved", appointment: EARLIER_PAARUNG, moved_to: ANSETZUNG, spielort_changed: false, stays: true },
      },
      {
        ...MAILED,
        key: "void",
        data: { kind: "spiel_moved", appointment: APPOINTMENT, moved_to: null, spielort_changed: false, stays: false },
      },
    ],
  },
  spiel_cancelled: {
    group: "saisonsAndSpiele",
    roles: ["kontakt", "schiedsrichter"],
    cases: [
      { ...MAILED, key: "ausgefallen", data: { kind: "spiel_cancelled", appointment: APPOINTMENT, sonderereignis: "ausgefallen" } },
      { ...MAILED, key: "annulliert", data: { kind: "spiel_cancelled", appointment: APPOINTMENT, sonderereignis: "annulliert" } },
      { ...MAILED, key: "nichtantreten", data: { kind: "spiel_cancelled", appointment: APPOINTMENT, sonderereignis: "nichtantreten_team2" } },
    ],
  },
  spiel_reinstated: {
    group: "saisonsAndSpiele",
    roles: ["kontakt", "schiedsrichter"],
    cases: [{ ...MAILED, key: "default", data: { kind: "spiel_reinstated", appointment: APPOINTMENT } }],
  },
  spiel_einteilung_lifted: {
    group: "saisonsAndSpiele",
    roles: ["schiedsrichter"],
    cases: [{ ...MAILED, key: "default", data: { kind: "spiel_einteilung_lifted", appointment: APPOINTMENT } }],
  },
  spiel_vorschlag_discarded: {
    group: "saisonsAndSpiele",
    roles: ["kontakt"],
    cases: [{ ...MAILED, key: "default", data: { kind: "spiel_vorschlag_discarded", appointment: APPOINTMENT } }],
  },
  aufstellung_reminder: {
    group: "saisonsAndSpiele",
    roles: ["kontakt"],
    cases: [
      {
        ...MAILED,
        key: "default",
        data: {
          kind: "aufstellung_reminder",
          ansetzung: ANSETZUNG,
          due_at: "2030-03-14T17:00:00Z",
          saison_id: SAISON,
          team: TEAM,
          team_id: TEAM_ID,
        },
      },
    ],
  },
  bericht_reminder: {
    group: "saisonsAndSpiele",
    roles: ["schiedsrichter"],
    cases: [{ ...MAILED, key: "default", data: { kind: "bericht_reminder", ansetzung: ANSETZUNG, saison_id: SAISON, spiel_id: "[Id]" } }],
  },
  spiel_awarded: {
    group: "saisonsAndSpiele",
    roles: ["kontakt"],
    cases: [
      {
        ...MAILED,
        key: "default",
        data: {
          kind: "spiel_awarded",
          spiel_nr: 35,
          spiel: APPOINTMENT,
          lost_by: "team2",
          before: { tore: { team1: 1, team2: 1 }, elfmeterschiessen: { team1: 4, team2: 5 } },
          after: { tore: { team1: 3, team2: 0 }, elfmeterschiessen: null },
        },
      },
    ],
  },
  schiedsrichter_confirmation: {
    group: "saisonsAndSpiele",
    roles: ["schiedsrichter"],
    // The league's own entry, and a club's, whose mail opens on the club's name.
    cases: [
      { ...LINKED, key: "default", data: { kind: "schiedsrichter_confirmation", deadline: DEADLINE, team: null } },
      { ...LINKED, key: "team", data: { kind: "schiedsrichter_confirmation", deadline: DEADLINE, team: TEAM } },
    ],
  },

  bewerbung_confirmation: {
    group: "bewerbungen",
    roles: ["kontakt"],
    cases: [
      {
        ...LINKED,
        key: "default",
        data: { kind: "bewerbung_confirmation", deadline: DEADLINE, name: NAME, seats: ["ansprechperson"], saison_id: SAISON },
      },
    ],
  },
  bewerbung_reminder: {
    group: "bewerbungen",
    roles: ["kontakt"],
    cases: [
      {
        ...LINKED,
        key: "default",
        data: { kind: "bewerbung_reminder", deadline: DEADLINE, name: NAME, seats: ["ansprechperson"], saison_id: SAISON },
      },
    ],
  },
  bewerbung_objection: {
    group: "bewerbungen",
    roles: ["kontakt"],
    cases: [
      {
        ...MAILED,
        key: "default",
        data: { kind: "bewerbung_objection", deadline: DEADLINE, declined: ["trainer"], seats: ["ansprechperson"], saison_id: SAISON },
      },
    ],
  },
  bewerbung_zusage: {
    group: "bewerbungen",
    roles: ["kontakt"],
    cases: [
      {
        ...MAILED,
        key: "default",
        data: {
          kind: "bewerbung_zusage",
          gruppe: "A",
          note: NOTE,
          seats: ["ansprechperson"],
          saison_id: SAISON,
          saison_starts_on: SAISON_START,
          shorthand: "[Kürzel]",
          team: TEAM,
          trikot_farbe: "blau",
        },
      },
    ],
  },
  bewerbung_absage: {
    group: "bewerbungen",
    roles: ["kontakt"],
    cases: [
      {
        ...MAILED,
        key: "default",
        data: { kind: "bewerbung_absage", reason: REASON, seats: ["ansprechperson"], saison_id: SAISON, team: TEAM },
      },
      {
        ...MAILED,
        key: "unconfirmed",
        data: { kind: "bewerbung_absage", reason: null, seats: ["ansprechperson"], saison_id: SAISON, team: TEAM },
      },
    ],
  },

  kontakt_confirmation: {
    group: "teams",
    roles: ["kontakt"],
    cases: [
      {
        ...LINKED,
        key: "default",
        data: { kind: "kontakt_confirmation", deadline: DEADLINE, name: NAME, seats: ["ansprechperson"], saison_id: SAISON, schule: TEAM },
      },
    ],
  },
  invitation: {
    group: "teams",
    roles: ["kontakt"],
    cases: [
      {
        ...MAILED,
        key: "default",
        data: {
          kind: "invitation",
          token: "Token",
          saison_id: SAISON,
          team: TEAM,
          replaces_mailed_link: false,
          registrierung_ends_on: DEADLINE,
        },
      },
      {
        ...MAILED,
        key: "replaced",
        data: { kind: "invitation", token: "Token", saison_id: SAISON, team: TEAM, replaces_mailed_link: true, registrierung_ends_on: null },
      },
    ],
  },
  austritt_notice: {
    group: "teams",
    roles: ["kontakt"],
    cases: [{ ...MAILED, key: "default", data: { kind: "austritt_notice", saison_id: SAISON, team: TEAM, spiele: [APPOINTMENT] } }],
  },
  austritt_departed: {
    group: "teams",
    roles: ["kontakt", "spieler"],
    cases: [
      {
        ...MAILED,
        key: "default",
        data: { kind: "austritt_departed", saison_id: SAISON, team: TEAM, austritt: { type: "rueckzug", date: DEADLINE } },
      },
      { ...MAILED, key: "replaced", data: { kind: "austritt_departed", saison_id: SAISON, team: TEAM, austritt: null } },
    ],
  },
  registrierung_confirmation: {
    group: "teams",
    roles: ["spieler"],
    cases: [{ ...LINKED, key: "default", data: { kind: "registrierung_confirmation", saison_id: SAISON, team: TEAM, deadline: DEADLINE } }],
  },
  registrierung_reminder: {
    group: "teams",
    roles: ["kontakt"],
    cases: [
      { ...MAILED, key: "one", data: { kind: "registrierung_reminder", waiting: 1, saison_id: SAISON, team: TEAM, team_id: TEAM_ID } },
      { ...MAILED, key: "several", data: { kind: "registrierung_reminder", waiting: 4, saison_id: SAISON, team: TEAM, team_id: TEAM_ID } },
    ],
  },
  registrierung_absage: {
    group: "teams",
    roles: ["spieler"],
    cases: [{ ...MAILED, key: "default", data: { kind: "registrierung_absage", saison_id: SAISON, team: TEAM, reason: null } }],
  },
  kader_admitted: {
    group: "teams",
    roles: ["spieler"],
    cases: [{ ...MAILED, key: "default", data: { kind: "kader_admitted", saison_id: SAISON, team: TEAM, released: false } }],
  },
  kader_retired: {
    group: "teams",
    roles: ["spieler"],
    cases: [{ ...MAILED, key: "default", data: { kind: "kader_retired", saison_id: SAISON, team: TEAM, released: false } }],
  },
  kader_released: {
    group: "teams",
    roles: ["kontakt"],
    cases: [{ ...MAILED, key: "default", data: { kind: "kader_released", saison_id: SAISON, team: TEAM, count: 3 } }],
  },

  sign_in_code: {
    group: "accessAndPrivacy",
    roles: EVERY_ROLE,
    cases: [{ ...MAILED, secret: "[Code]", key: "default", data: { kind: "sign_in_code" } }],
  },
  address_code: {
    group: "accessAndPrivacy",
    roles: EVERY_ROLE,
    cases: [
      { ...MAILED, secret: "[Code]", key: "previous", data: { kind: "address_code", mailbox: "previous" } },
      { ...MAILED, secret: "[Code]", key: "new", data: { kind: "address_code", mailbox: "new" } },
    ],
  },
  passkey_added: {
    group: "accessAndPrivacy",
    roles: ["administration"],
    cases: [{ ...MAILED, key: "default", data: { kind: "passkey_added", instant: INSTANT } }],
  },
  passkey_erased: {
    group: "accessAndPrivacy",
    roles: ["administration"],
    cases: [{ ...MAILED, key: "default", data: { kind: "passkey_erased", instant: INSTANT } }],
  },
  account_erasure: {
    group: "accessAndPrivacy",
    roles: EVERY_ROLE,
    // Its link's token is the row's secret.
    cases: [{ ...MAILED, secret: LINKED.token, key: "default", data: { kind: "account_erasure" } }],
  },
  deletion_notice: {
    group: "accessAndPrivacy",
    roles: EVERY_ROLE,
    cases: [
      { ...MAILED, key: "account", data: { kind: "deletion_notice", saison_id: null } },
      { ...MAILED, key: "bewerbung", data: { kind: "deletion_notice", saison_id: SAISON } },
    ],
  },
  address_change_link: {
    group: "accessAndPrivacy",
    roles: EVERY_ROLE,
    cases: [{ ...LINKED, key: "default", data: { kind: "address_change_link" } }],
  },
  address_change_notice: {
    group: "accessAndPrivacy",
    roles: EVERY_ROLE,
    cases: [{ ...LINKED, key: "default", data: { kind: "address_change_notice" } }],
  },
  address_change_effective: {
    group: "accessAndPrivacy",
    roles: EVERY_ROLE,
    cases: [{ ...MAILED, key: "default", data: { kind: "address_change_effective", instant: INSTANT } }],
  },
  address_change_discarded: {
    group: "accessAndPrivacy",
    roles: EVERY_ROLE,
    cases: [{ ...MAILED, key: "default", data: { kind: "address_change_discarded" } }],
  },
  grant: {
    group: "accessAndPrivacy",
    roles: ["administration"],
    cases: [
      { ...MAILED, key: "granted", data: GRANTED },
      { ...MAILED, key: "granted_withdrawn", data: GRANT_ENDED },
      { ...MAILED, key: "revoked", data: { ...GRANT_ENDED, change: "revoked", stage: "completed" } },
      { ...MAILED, key: "revoked_own", data: { ...GRANT_ENDED, change: "revoked", stage: "completed", concerned: true } },
      { ...MAILED, key: "handover", data: { ...GRANT_ENDED, change: "handover", stage: "completed" } },
      { ...MAILED, key: "handover_own", data: { ...GRANT_ENDED, change: "handover", stage: "completed", concerned: true, owner: true } },
      { ...MAILED, key: "address", data: { ...HELD, change: "address", new_address: MASKED_ADDRESS } },
      { ...MAILED, key: "address_withdrawn", data: { ...GRANT_ENDED, change: "address", new_address: MASKED_ADDRESS } },
      // The new address is erased, so the notice names the standing one alone.
      { ...MAILED, key: "address_kept", data: { ...GRANT_ENDED, change: "address" } },
      { ...MAILED, key: "address_completed", data: { ...GRANT_ENDED, change: "address", stage: "completed", new_address: MASKED_ADDRESS } },
      {
        ...MAILED,
        key: "address_completed_own",
        data: { ...GRANT_ENDED, change: "address", stage: "completed", new_address: MASKED_ADDRESS, concerned: true },
      },
    ],
  },
  ban: {
    group: "accessAndPrivacy",
    roles: EVERY_ROLE,
    cases: [{ ...MAILED, key: "default", data: { kind: "ban", ban_reason: REASON, last_day: "2035-12-31" } }],
  },
  withdrawal_notice: {
    group: "accessAndPrivacy",
    roles: ["administration"],
    cases: [
      { ...MAILED, key: "withdrawn", data: WITHDRAWAL },
      { ...MAILED, key: "withdrawn_pupil", data: { ...WITHDRAWAL, phone: null, withdrawn: ["instagram_name", "instagram_media"] } },
      {
        ...MAILED,
        key: "withdrawn_schiedsrichter",
        data: { ...WITHDRAWAL, as_schiedsrichter: true, withdrawn: ["whatsapp"], whatsapp_elsewhere: true },
      },
      { ...MAILED, key: "erased", data: { ...WITHDRAWAL, erased: true } },
    ],
  },
  report: {
    group: "accessAndPrivacy",
    roles: EVERY_ROLE,
    cases: [
      { ...MAILED, key: "received", data: { kind: "report", stage: "received" } },
      { ...MAILED, key: "removed", data: { kind: "report", stage: "removed" } },
      { ...MAILED, key: "kept", data: { kind: "report", stage: "kept" } },
    ],
  },
  report_notice: {
    group: "accessAndPrivacy",
    roles: ["administration"],
    cases: [{ ...MAILED, key: "default", data: { kind: "report_notice", reason: "sexual" } }],
  },
  picture_removed: {
    group: "accessAndPrivacy",
    roles: ["kontakt", "spieler"],
    cases: [
      { ...MAILED, key: "photo", data: { kind: "picture_removed", object: "photo", reason: "person" } },
      { ...MAILED, key: "logo", data: { kind: "picture_removed", object: "logo", reason: "other" } },
    ],
  },
};
