import type {
  FLActionLogRetentionYears,
  FLAufstellungDueDays,
  FLAufstellungLockHours,
  FLAufstellungReminderDays,
  FLBanDurationYears,
  FLConfirmationDeadlineDays,
  FLMailboxAnchorRetentionHours,
  FLOutboxRetentionDays,
  FLRegistrierungReminderDays,
  FLSchiedsrichterMinAgeYears,
  FLSpielbestaetigungDeadlineDays,
  FLSpielReminderDays,
  FLSpielRequestLeadDays,
} from "./generated/client/types";

// The participation agreement's two sums stand here alone, since the backend judges nothing by them.

/** The fixed sum a team pays for each of its fixtures, beside its Kostenanteil. */
export const KOSTENBEITRAG_EUROS = 25;

/** The most one team's Kostenanteil for a fixture may be without the team's consent in text form. */
export const KOSTENANTEIL_CAP_EUROS = 100;

// Each bound below is held by `satisfies` to the backend's published one, so the backend moving one fails the type check.

/**
 * The days every confirmation link answers, an application's seat, a registration and a referee's entry alike, and the
 * days a declined application or registration stands before its sweep deletes it.
 */
export const CONFIRMATION_DEADLINE_DAYS = 14 satisfies FLConfirmationDeadlineDays;

/** How many years a ban runs past its own, to 31 December: the ban list's dialog and the privacy notice state it. */
export const BAN_DURATION_YEARS = 5 satisfies FLBanDurationYears;

/** The age from which a person may referee for the league. */
export const SCHIEDSRICHTER_MIN_AGE = 16 satisfies FLSchiedsrichterMinAgeYears;

// The bounds below are the backend's alone, and the team's guide states each.

/** How long before a match a party answers its date at the latest. */
export const SPIELBESTAETIGUNG_DEADLINE_DAYS = 7 satisfies FLSpielbestaetigungDeadlineDays;

/** How long before that deadline a match's parties are first asked. */
export const SPIEL_REQUEST_LEAD_DAYS = 14 satisfies FLSpielRequestLeadDays;

/** How long before that deadline a team that has not answered is reminded. */
export const SPIEL_REMINDER_DAYS = 3 satisfies FLSpielReminderDays;

/** How long before a match a team is reminded of a missing line-up, when it is due, and when it locks. */
export const AUFSTELLUNG_REMINDER_DAYS = 2 satisfies FLAufstellungReminderDays;
export const AUFSTELLUNG_DUE_DAYS = 1 satisfies FLAufstellungDueDays;
export const AUFSTELLUNG_LOCK_HOURS = 1 satisfies FLAufstellungLockHours;

/** How long a confirmed registration waits before its team is reminded of it. */
export const REGISTRIERUNG_REMINDER_DAYS = 3 satisfies FLRegistrierungReminderDays;

// The bounds below are the backend's alone, and the privacy notice states each.

/** How long the Protokoll keeps a row. */
export const ACTION_LOG_RETENTION_YEARS = 1 satisfies FLActionLogRetentionYears;

/** How long a mailbox's pseudonymised document outlives the last press naming it. */
export const MAILBOX_ANCHOR_RETENTION_HOURS = 1 satisfies FLMailboxAnchorRetentionHours;

/** How long a sent or given-up mail's row stands. */
export const OUTBOX_RETENTION_DAYS = 30 satisfies FLOutboxRetentionDays;
