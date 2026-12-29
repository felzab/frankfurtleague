export type Bound = string | number | boolean | number[];

export type Code = (typeof Code)[keyof typeof Code];

export const Code = {
  document_not_found: "document_not_found",
  duplicate_key: "duplicate_key",
  version_stale: "version_stale",
  database_failed: "database_failed",
  unknown_outcome: "unknown_outcome",
  activate_saison_unfinished: "activate_saison_unfinished",
  create_saison_future_stands: "create_saison_future_stands",
  saison_past: "saison_past",
  activate_target_undrawn: "activate_target_undrawn",
  activate_spieltage_undated: "activate_spieltage_undated",
  link_invalid: "link_invalid",
  address_change_ended: "address_change_ended",
  link_expired: "link_expired",
  address_change_taken: "address_change_taken",
  address_change_unchanged: "address_change_unchanged",
  address_change_started_recently: "address_change_started_recently",
  address_change_nothing: "address_change_nothing",
  ansetzung_unanswerable: "ansetzung_unanswerable",
  ansetzung_vorschlag_past: "ansetzung_vorschlag_past",
  ansetzung_vorschlag_unchanged: "ansetzung_vorschlag_unchanged",
  ansetzung_not_actionable: "ansetzung_not_actionable",
  ansetzung_foreign_row: "ansetzung_foreign_row",
  access_key_refused: "access_key_refused",
  missing_actor: "missing_actor",
  actor_not_admin: "actor_not_admin",
  session_refused: "session_refused",
  grant_exists: "grant_exists",
  grant_owner: "grant_owner",
  grant_barred: "grant_barred",
  address_barred: "address_barred",
  grant_only_owner: "grant_only_owner",
  grant_handover_waiting: "grant_handover_waiting",
  grant_not_in_effect: "grant_not_in_effect",
  bericht_not_played: "bericht_not_played",
  bericht_not_officiated: "bericht_not_officiated",
  bericht_cancelled: "bericht_cancelled",
  bericht_elfmeter_in_the_gruppe: "bericht_elfmeter_in_the_gruppe",
  aufstellung_locked: "aufstellung_locked",
  aufstellung_spiel_undated: "aufstellung_spiel_undated",
  bewerbung_already_decided: "bewerbung_already_decided",
  bewerbung_schule_unusable: "bewerbung_schule_unusable",
  bewerbung_window_closed: "bewerbung_window_closed",
  bewerbung_submission_subject_unresolved: "bewerbung_submission_subject_unresolved",
  bewerbung_picked_team_unusable: "bewerbung_picked_team_unusable",
  bewerbung_picked_team_already_entered: "bewerbung_picked_team_already_entered",
  bewerbung_seat_already_answered: "bewerbung_seat_already_answered",
  bewerbung_seat_erased: "bewerbung_seat_erased",
  confirmation_age: "confirmation_age",
  bewerbung_kontakte_unconfirmed: "bewerbung_kontakte_unconfirmed",
  bewerbung_kontakt_repeated: "bewerbung_kontakt_repeated",
  trikot_farbe_taken: "trikot_farbe_taken",
  team_name_taken: "team_name_taken",
  team_entry_bewerbung_open: "team_entry_bewerbung_open",
  booking_unknown_resource: "booking_unknown_resource",
  booking_unconfirmed_schiedsrichter: "booking_unconfirmed_schiedsrichter",
  booking_without_schein: "booking_without_schein",
  booking_schein_expires: "booking_schein_expires",
  booking_own_team: "booking_own_team",
  spiel_double_booked: "spiel_double_booked",
  spiel_outside_spieltag: "spiel_outside_spieltag",
  spieltag_outside_saison: "spieltag_outside_saison",
  spieltag_span_below_spiele: "spieltag_span_below_spiele",
  saison_span_below_spieltage: "saison_span_below_spieltage",
  saison_span_below_spielplan: "saison_span_below_spielplan",
  spieltag_start_out_of_order: "spieltag_start_out_of_order",
  saison_start_taken_place: "saison_start_taken_place",
  saison_start_austritt_stored: "saison_start_austritt_stored",
  registrierung_window_reaches_saison_start: "registrierung_window_reaches_saison_start",
  invitation_team_not_entered: "invitation_team_not_entered",
  choices_stale: "choices_stale",
  giving_not_allowed: "giving_not_allowed",
  eligibility_disqualified: "eligibility_disqualified",
  eligibility_team_not_in_saison: "eligibility_team_not_in_saison",
  entry_saison_not_future: "entry_saison_not_future",
  entry_gruppe_not_offered: "entry_gruppe_not_offered",
  entry_gruppe_full: "entry_gruppe_full",
  entry_gruppe_locked: "entry_gruppe_locked",
  team_retired: "team_retired",
  role_not_held: "role_not_held",
  kontakt_seat_without_confirmation: "kontakt_seat_without_confirmation",
  kontakt_email_taken: "kontakt_email_taken",
  kontakt_phone_taken: "kontakt_phone_taken",
  kontakt_row_without_saison: "kontakt_row_without_saison",
  kontakt_saison_past: "kontakt_saison_past",
  own_address: "own_address",
  owner_erasure: "owner_erasure",
  admin_address: "admin_address",
  foreign_address_change: "foreign_address_change",
  no_owner: "no_owner",
  registrierung_closed: "registrierung_closed",
  registrierung_stufe_not_allowed: "registrierung_stufe_not_allowed",
  confirmation_exists: "confirmation_exists",
  registrierung_unconfirmed: "registrierung_unconfirmed",
  registrierung_person_not_named: "registrierung_person_not_named",
  registrierung_already_in_kader: "registrierung_already_in_kader",
  replace_saison_started: "replace_saison_started",
  replace_incoming_already_entered: "replace_incoming_already_entered",
  replace_one_team_on_both_ends: "replace_one_team_on_both_ends",
  ergebnis_side_emptied: "ergebnis_side_emptied",
  ergebnis_before_saison_start: "ergebnis_before_saison_start",
  photo_unreadable: "photo_unreadable",
  spiel_photos_full: "spiel_photos_full",
  retire_blocked: "retire_blocked",
  spielort_still_booked: "spielort_still_booked",
  schiedsrichter_still_assigned: "schiedsrichter_still_assigned",
  no_route: "no_route",
  method_not_served: "method_not_served",
  rules_bracket_impossible: "rules_bracket_impossible",
  rules_gruppen_in_use: "rules_gruppen_in_use",
  rules_capacity_below_use: "rules_capacity_below_use",
  rules_saison_started: "rules_saison_started",
  rules_qualifiers_above_gruppe: "rules_qualifiers_above_gruppe",
  rules_points_out_of_order: "rules_points_out_of_order",
  rules_kader_below_use: "rules_kader_below_use",
  rules_forfeit_sieger_not_ahead: "rules_forfeit_sieger_not_ahead",
  rules_shape_after_spielplan: "rules_shape_after_spielplan",
  schiedsrichter_retired: "schiedsrichter_retired",
  schiedsrichter_no_address: "schiedsrichter_no_address",
  schiedsrichter_address_only_per_change: "schiedsrichter_address_only_per_change",
  ban_list_no_saison: "ban_list_no_saison",
  ban_list_admin: "ban_list_admin",
  spielplan_already_drawn: "spielplan_already_drawn",
  spielplan_gruppen_off_rules: "spielplan_gruppen_off_rules",
  spielplan_undraw_outside_its_window: "spielplan_undraw_outside_its_window",
  spielplan_berichte_submitted: "spielplan_berichte_submitted",
  spieltag_occupied: "spieltag_occupied",
  spieltag_occupied_by_the_resolution: "spieltag_occupied_by_the_resolution",
  voided_results_stale: "voided_results_stale",
  kader_team_not_in_saison: "kader_team_not_in_saison",
  kader_full: "kader_full",
  kader_rolle_taken: "kader_rolle_taken",
  kader_nummer_outside_range: "kader_nummer_outside_range",
  kader_stufe_not_allowed: "kader_stufe_not_allowed",
  spieler_not_in_kader: "spieler_not_in_kader",
  spieler_not_released: "spieler_not_released",
  state_ergebnis_on_a_non_event: "state_ergebnis_on_a_non_event",
  state_forfeit_without_two_sides: "state_forfeit_without_two_sides",
  swap_not_a_swap: "swap_not_a_swap",
  swap_saison_started: "swap_saison_started",
  austritt_before_saison_start: "austritt_before_saison_start",
  payload_refused: "payload_refused",
  body_unreadable: "body_unreadable",
  wiring_unsupported: "wiring_unsupported",
  wiring_seed_past_the_opening_round: "wiring_seed_past_the_opening_round",
  wiring_gruppe_not_run: "wiring_gruppe_not_run",
  unhandled_crash: "unhandled_crash",
  stored_data_invalid: "stored_data_invalid",
} as const;

export type FLGruppenNames = (typeof FLGruppenNames)[keyof typeof FLGruppenNames];

export const FLGruppenNames = {
  A: "A",
  B: "B",
  C: "C",
  D: "D",
  E: "E",
  F: "F",
  G: "G",
  H: "H",
  I: "I",
  J: "J",
  K: "K",
  L: "L",
  M: "M",
  N: "N",
  O: "O",
  P: "P",
} as const;

export type FLTrikotFarbe = (typeof FLTrikotFarbe)[keyof typeof FLTrikotFarbe];

export const FLTrikotFarbe = {
  schwarz: "schwarz",
  weiss: "weiss",
  grau: "grau",
  braun: "braun",
  bordeaux: "bordeaux",
  rot: "rot",
  koralle: "koralle",
  orange: "orange",
  gold: "gold",
  gelb: "gelb",
  limette: "limette",
  hellgruen: "hellgruen",
  gruen: "gruen",
  smaragd: "smaragd",
  tuerkis: "tuerkis",
  cyan: "cyan",
  hellblau: "hellblau",
  meerblau: "meerblau",
  blau: "blau",
  dunkelblau: "dunkelblau",
  flieder: "flieder",
  violett: "violett",
  magenta: "magenta",
  rosa: "rosa",
} as const;

/**
 * How an accepted school enters the application's season, and a note to its people.
 */
export interface FLAcceptBewerbungPayload {
  gruppe: FLGruppenNames;
  note: string | null;
  shorthand: string | null;
  trikot_farbe: FLTrikotFarbe | null;
  /** @minimum 0 */
  version: number;
}

export type FLAddressChangeWaitsOn = (typeof FLAddressChangeWaitsOn)[keyof typeof FLAddressChangeWaitsOn];

export const FLAddressChangeWaitsOn = {
  previous_address: "previous_address",
  new_address: "new_address",
  waiting_period: "waiting_period",
} as const;

export type FLAddressChangeWay = (typeof FLAddressChangeWay)[keyof typeof FLAddressChangeWay];

export const FLAddressChangeWay = {
  account: "account",
  waiting_period: "waiting_period",
} as const;

/**
 * The signed-in address's live change.
 */
export interface FLAccountAddressChangeOpen {
  effective_from: string | null;
  email: string;
  expired: boolean;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  valid_until: string | null;
  waits_on: FLAddressChangeWaitsOn;
  way: FLAddressChangeWay;
}

/**
 * The change pending on the signed-in address.
 */
export interface FLAccountAddressChangeResponse {
  open: FLAccountAddressChangeOpen | null;
}

/**
 * Each choice's state where the account page was served, null where the record carried no evidence for it.
 *
 * A consent PATCH's precondition, echoed back as served, never a secret.
 */
export interface FLEinwilligungState {
  media: string | null;
  scope: string | null;
}

export type FLKontaktSeat = (typeof FLKontaktSeat)[keyof typeof FLKontaktSeat];

export const FLKontaktSeat = {
  trainer: "trainer",
  ansprechperson: "ansprechperson",
  stellvertretung: "stellvertretung",
} as const;

/**
 * What one held seat stores of its person, the address being the account's own.
 */
export interface FLAccountSeatPerson {
  birth_date: string | null;
  first_name: string;
  last_name: string;
  phone: string;
  seat: FLKontaktSeat;
}

export type FLKontaktKenntnisnahmeScope = (typeof FLKontaktKenntnisnahmeScope)[keyof typeof FLKontaktKenntnisnahmeScope];

export const FLKontaktKenntnisnahmeScope = {
  kontakt_data: "kontakt_data",
  kontakt_data_whatsapp: "kontakt_data_whatsapp",
} as const;

/**
 * One pending application on which the address holds a confirmed contact seat, with its two choices to withdraw.
 *
 * Pending alone: an accepted application's seats are its season row's, listed under `seats`.
 */
export interface FLAccountBewerbungSeatEinwilligung {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  bewerbung_id: string;
  evidence_state: FLEinwilligungState;
  media: boolean;
  /** @minItems 1 */
  persons: FLAccountSeatPerson[];
  saison_id: string;
  scope: FLKontaktKenntnisnahmeScope;
  /** @minItems 1 */
  seats: FLKontaktSeat[];
  seats_confirmed: number;
}

export type FLEinwilligungScope = (typeof FLEinwilligungScope)[keyof typeof FLEinwilligungScope];

export const FLEinwilligungScope = {
  kader_public: "kader_public",
  internal: "internal",
} as const;

/**
 * A person's own record's two consent choices.
 */
export interface FLAccountEinwilligung {
  media: boolean;
  scope: FLEinwilligungScope;
}

export interface FLEinwilligungStatePayload {
  media: string | null;
  scope: string | null;
}

export type FLMediaTextVersion = "2026-11-media-1";

export type FLNameKaderTextVersion = "2027-01-name-kader-2";

/**
 * A pupil's two wordings: the name and the media switch.
 */
export interface FLSpielerTextVersions {
  media: FLMediaTextVersion;
  scope: FLNameKaderTextVersion;
}

/**
 * A pupil's or a registration's own two choices on their record.
 */
export interface FLAccountEinwilligungPayload {
  evidence_state: FLEinwilligungStatePayload;
  media: boolean;
  scope: FLEinwilligungScope;
  text_versions: FLSpielerTextVersions;
}

/**
 * One pending registration its pupil confirmed: its choices to withdraw, and what it stores.
 */
export interface FLAccountRegistrierungEinwilligung {
  birth_date: string | null;
  evidence_state: FLEinwilligungState;
  first_name: string;
  last_name: string;
  media: boolean;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  registrierung_id: string;
  saison_id: string;
  scope: FLEinwilligungScope;
  team_name: string | null;
}

export interface FLKontakt {
  email: string | null;
  phone: string | null;
}

/**
 * One of the signed-in person's referee records: its stored data, its fee and its consent.
 */
export interface FLAccountSchiedsrichterEinwilligung {
  birth_date: string | null;
  default_payment: number | null;
  einwilligung: FLAccountEinwilligung;
  evidence_state: FLEinwilligungState;
  givable: boolean;
  kontakt: FLKontakt;
  /** @minLength 1 */
  name: string;
  schein_expires_on: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  schiedsrichter_id: string;
  team_name: string | null;
}

/**
 * One team season on which the address holds a confirmed contact seat: its WhatsApp and media choices, and what each held seat stores.
 *
 * Per season row and not per seat: one person holding two of a row's seats answers one choice for both.
 */
export interface FLAccountSeatEinwilligung {
  evidence_state: FLEinwilligungState;
  givable: boolean;
  media: boolean;
  /** @minItems 1 */
  persons: FLAccountSeatPerson[];
  saison_id: string;
  scope: FLKontaktKenntnisnahmeScope;
  /** @minItems 1 */
  seats: FLKontaktSeat[];
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  team_name: string;
}

/**
 * The signed-in pupil's own record: its stored data, its photo and its consent.
 */
export interface FLAccountSpielerEinwilligung {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  birth_date: string;
  einwilligung: FLAccountEinwilligung;
  evidence_state: FLEinwilligungState;
  /** @minLength 1 */
  first_name: string;
  last_name: string | null;
  photo_id: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieler_id: string;
}

/**
 * Every confirmed consent record the signed-in address holds, empty where it holds none.
 *
 * The referees a list where the pupil is one: `spieler.email` is unique, a referee's typed address is not.
 */
export interface FLAccountEinwilligungenResponse {
  bewerbungen: FLAccountBewerbungSeatEinwilligung[];
  registrierungen: FLAccountRegistrierungEinwilligung[];
  schiedsrichter: FLAccountSchiedsrichterEinwilligung[];
  seats: FLAccountSeatEinwilligung[];
  spieler: FLAccountSpielerEinwilligung | null;
}

/**
 * One seat on an application, of any status.
 */
export interface FLAccountErasureBewerbung {
  first_name: string;
  last_name: string;
  saison_id: string;
  seat: FLKontaktSeat;
}

export const FLAccountErasureDataValue = {
  kind: "account_erasure",
} as const;
export type FLAccountErasureData = typeof FLAccountErasureDataValue;

/**
 * One registration, pending or declined.
 */
export interface FLAccountErasureRegistrierung {
  first_name: string;
  last_name: string;
  saison_id: string;
  team_name: string | null;
}

export interface FLAccountErasureSchiedsrichter {
  name: string | null;
}

/**
 * One seat on a team's season row, named as the row names it.
 */
export interface FLAccountErasureSeat {
  first_name: string;
  last_name: string;
  saison_id: string;
  seat: FLKontaktSeat;
  team_name: string;
}

export interface FLAccountErasureSpieler {
  first_name: string;
  last_name: string | null;
}

export type FLAdminTier = (typeof FLAdminTier)[keyof typeof FLAdminTier];

export const FLAdminTier = {
  owner: "owner",
  administration: "administration",
} as const;

export interface FLAccountErasureViewResponse {
  /** @minimum 0 */
  address_change: number;
  admin_tier: FLAdminTier | null;
  bewerbungen: FLAccountErasureBewerbung[];
  in_kader: boolean;
  registrierungen: FLAccountErasureRegistrierung[];
  schiedsrichter: FLAccountErasureSchiedsrichter[];
  seats: FLAccountErasureSeat[];
  /** @minimum 0 */
  spiele: number;
  spieler: FLAccountErasureSpieler | null;
}

export type FLAction = (typeof FLAction)[keyof typeof FLAction];

export const FLAction = {
  saisoncreated: "saison.created",
  saisonchanged: "saison.changed",
  saisonactivated: "saison.activated",
  saisongruppen_swapped: "saison.gruppen_swapped",
  saisonspielplan_created: "saison.spielplan_created",
  saisonspielplan_deleted: "saison.spielplan_deleted",
  saisoninvitations_dispatched: "saison.invitations_dispatched",
  spieltagchanged: "spieltag.changed",
  spielchanged: "spiel.changed",
  spielergebnis_changed: "spiel.ergebnis_changed",
  spielphoto_added: "spiel.photo_added",
  spielphoto_removed: "spiel.photo_removed",
  spielbestaetigungentered: "spielbestaetigung.entered",
  spielbestaetigungvorschlag_discarded: "spielbestaetigung.vorschlag_discarded",
  spielbestaetigungvorschlag_adopted: "spielbestaetigung.vorschlag_adopted",
  spielbestaetigunganswered: "spielbestaetigung.answered",
  spielberichtsaved: "spielbericht.saved",
  aufstellungsaved: "aufstellung.saved",
  teamcreated: "team.created",
  teamentered: "team.entered",
  teamchanged: "team.changed",
  teamlogo_changed: "team.logo_changed",
  teamlogo_removed: "team.logo_removed",
  teamretired: "team.retired",
  teamreactivated: "team.reactivated",
  teamaustritt_entered: "team.austritt_entered",
  teamseat_changed: "team.seat_changed",
  teamseat_objected: "team.seat_objected",
  teamseat_einwilligung_withdrawn: "team.seat_einwilligung_withdrawn",
  teamreplaced: "team.replaced",
  teaminvitation_created: "team.invitation_created",
  teaminvitation_withdrawn: "team.invitation_withdrawn",
  teamkader_released: "team.kader_released",
  bewerbungaccepted: "bewerbung.accepted",
  bewerbungdeclined: "bewerbung.declined",
  bewerbungseat_changed: "bewerbung.seat_changed",
  bewerbungseat_objected: "bewerbung.seat_objected",
  bewerbungseat_einwilligung_withdrawn: "bewerbung.seat_einwilligung_withdrawn",
  registrierungadmitted: "registrierung.admitted",
  registrierungdeclined: "registrierung.declined",
  registrierungeinwilligung_withdrawn: "registrierung.einwilligung_withdrawn",
  spielerchanged: "spieler.changed",
  spielerphoto_removed: "spieler.photo_removed",
  spielerderegistered: "spieler.deregistered",
  spielerreactivated: "spieler.reactivated",
  spielerreleased: "spieler.released",
  spielereinwilligung_withdrawn: "spieler.einwilligung_withdrawn",
  schiedsrichtercreated: "schiedsrichter.created",
  schiedsrichterchanged: "schiedsrichter.changed",
  schiedsrichterretired: "schiedsrichter.retired",
  schiedsrichterreactivated: "schiedsrichter.reactivated",
  schiedsrichterobjected: "schiedsrichter.objected",
  schiedsrichtereinwilligung_withdrawn: "schiedsrichter.einwilligung_withdrawn",
  spielortcreated: "spielort.created",
  spielortchanged: "spielort.changed",
  spielortretired: "spielort.retired",
  spielortreactivated: "spielort.reactivated",
  grantadded: "grant.added",
  grantremoved: "grant.removed",
  grantaddition_withdrawn: "grant.addition_withdrawn",
  granthandover_started: "grant.handover_started",
  granthandover_withdrawn: "grant.handover_withdrawn",
  granthandover_completed: "grant.handover_completed",
  grantaddress_change_started: "grant.address_change_started",
  grantaddress_switched: "grant.address_switched",
  banadded: "ban.added",
  banremoved: "ban.removed",
  reportphoto_removed: "report.photo_removed",
  reportlogo_removed: "report.logo_removed",
  reportdeclined: "report.declined",
  address_changestarted: "address_change.started",
  address_changediscarded: "address_change.discarded",
  address_changestopped: "address_change.stopped",
  erasureon_request: "erasure.on_request",
  erasureown: "erasure.own",
  retentionbewerbungen: "retention.bewerbungen",
  retentionkontakte: "retention.kontakte",
  retentionspielbestaetigungen: "retention.spielbestaetigungen",
  retentionspielberichte: "retention.spielberichte",
  retentionspiel_photos: "retention.spiel_photos",
  retentionregistrierungen: "retention.registrierungen",
  retentionschiedsrichter: "retention.schiedsrichter",
  retentionspieler: "retention.spieler",
  retentionaddress_changes: "retention.address_changes",
  retentionbans: "retention.bans",
} as const;

export interface FLActionLogByOptionsResponse {
  by_options: string[];
}

/**
 * One recorded act.
 */
export interface FLActionLogEntry {
  action: FLAction;
  at: string;
  by: string;
  count: number | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  label: string | null;
  saison_id: string | null;
  spiel_nr: number | null;
  team: string | null;
}

export type FLActionType = (typeof FLActionType)[keyof typeof FLActionType];

export const FLActionType = {
  saison: "saison",
  spieltag: "spieltag",
  spiel: "spiel",
  spielbestaetigung: "spielbestaetigung",
  spielbericht: "spielbericht",
  aufstellung: "aufstellung",
  team: "team",
  bewerbung: "bewerbung",
  registrierung: "registrierung",
  spieler: "spieler",
  schiedsrichter: "schiedsrichter",
  spielort: "spielort",
  grant: "grant",
  ban: "ban",
  report: "report",
  address_change: "address_change",
  erasure: "erasure",
  retention: "retention",
} as const;

/**
 * What the action log's read narrows by.
 */
export interface FLActionLogFilterPayload {
  by?: string | null;
  cursor?: string | null;
  from_day?: string | null;
  q?: string | null;
  saison_id?: string | null;
  spiel_nr?: number | null;
  type?: FLActionType[] | null;
}

export interface FLActionLogListResponse {
  action_log: FLActionLogEntry[];
  cursor: string | null;
}

export type FLActionLogPageSize = 50;

export type FLActionLogRetentionYears = 1;

export type FLActorRole = (typeof FLActorRole)[keyof typeof FLActorRole];

export const FLActorRole = {
  kontakt: "kontakt",
  schiedsrichter: "schiedsrichter",
  system: "system",
  person: "person",
} as const;

export interface FLAddress {
  /** @minLength 1 */
  city: string;
  district: string;
  /** @pattern ^([0-9\-abcABC]+)?$ */
  house_number: string;
  /** @pattern ^[0-9]{5}$ */
  postcode: string;
  /** @minLength 1 */
  street: string;
}

/**
 * Exactly one key: the new mailbox's link token, or the change a re-send names.
 */
export interface FLAddressChangeAddressPayload {
  address_change_id?: string | null;
  token?: string | null;
}

/**
 * A live change's new address and nothing else, server to server alone.
 */
export interface FLAddressChangeAddressResponse {
  email: string | null;
}

export type FLOutboxDeliveryState = (typeof FLOutboxDeliveryState)[keyof typeof FLOutboxDeliveryState];

export const FLOutboxDeliveryState = {
  delivered: "delivered",
  delayed: "delayed",
  undeliverable: "undeliverable",
  suppressed: "suppressed",
  complaint: "complaint",
} as const;

export interface FLOutboxDelivery {
  state: FLOutboxDeliveryState;
}

export type FLOutboxRowState = (typeof FLOutboxRowState)[keyof typeof FLOutboxRowState];

export const FLOutboxRowState = {
  open: "open",
  sent: "sent",
  held: "held",
  barred: "barred",
  dropped: "dropped",
  abandoned: "abandoned",
} as const;

/**
 * What became of the last mail owed about one record and seat, as an editor reads it beside the link.
 */
export interface FLOutboxStatus {
  delivery: FLOutboxDelivery | null;
  state: FLOutboxRowState;
  /** Whether the mail did not arrive: given up, or refused, suppressed or marked as spam by its recipient. */
  readonly undeliverable: boolean;
}

/**
 * One live change, with both its addresses.
 */
export interface FLAddressChangeAdminOpen {
  address: string;
  delivery: FLOutboxStatus | null;
  effective_from: string | null;
  email: string;
  expired: boolean;
  holder: FLAdminTier | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  valid_until: string | null;
  waits_on: FLAddressChangeWaitsOn;
}

/**
 * The running changes this administrator may act on, newest first.
 */
export interface FLAddressChangeAdminListResponse {
  changes: FLAddressChangeAdminOpen[];
}

/**
 * The address a change starts on, and the address it goes to.
 */
export interface FLAddressChangeAdminPayload {
  /**
   * @minLength 1
   * @maxLength 254
   */
  address: string;
  /**
   * @minLength 1
   * @maxLength 254
   */
  email: string;
}

export type FLAddressChangeAnswer = (typeof FLAddressChangeAnswer)[keyof typeof FLAddressChangeAnswer];

export const FLAddressChangeAnswer = {
  confirmed: "confirmed",
  declined: "declined",
} as const;

export interface FLAddressChangeAnswerPayload {
  answer: FLAddressChangeAnswer;
  /**
   * @minLength 1
   * @maxLength 128
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  token: string;
}

/**
 * The answer recorded, and no new address: the notices an effect owes are queued, never answered.
 */
export interface FLAddressChangeAnswerResponse {
  address: string | null;
  answer: FLAddressChangeAnswer;
  effective: boolean;
  effective_from: string | null;
}

/**
 * The new mailbox's notice that a confirmed change did not take effect: never why, nor the address on file.
 */
export const FLAddressChangeDiscardedDataValue = {
  kind: "address_change_discarded",
} as const;
export type FLAddressChangeDiscardedData = typeof FLAddressChangeDiscardedDataValue;

/**
 * The replaced address's notice that the change took effect.
 */
export interface FLAddressChangeEffectiveData {
  instant: string;
  kind: "address_change_effective";
}

export type FLAddressChangeEndKind = (typeof FLAddressChangeEndKind)[keyof typeof FLAddressChangeEndKind];

export const FLAddressChangeEndKind = {
  effective: "effective",
  declined: "declined",
  stopped: "stopped",
  expired: "expired",
  replaced: "replaced",
  discarded: "discarded",
} as const;

/**
 * The new mailbox's link to confirm an address change, minted at the hand-out into the change's `token_hashes`.
 */
export interface FLAddressChangeLinkData {
  holder: FLAdminTier | null;
  kind: "address_change_link";
  way: FLAddressChangeWay;
}

export interface FLAddressChangeMovesDonePayload {
  /**
   * @minItems 1
   * @maxItems 1024
   * @items.pattern ^[0-9a-fA-F]{24}$
   */
  ids: string[];
}

export interface FLAddressChangeOpenMove {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  new: string;
  old: string;
}

/**
 * The sign-in accounts the effects still owe to carry, server to server alone: each names two addresses.
 *
 * A page at a time; a full page means more wait.
 */
export interface FLAddressChangeMovesResponse {
  moves: FLAddressChangeOpenMove[];
}

export type FLAddressChangeNewState = (typeof FLAddressChangeNewState)[keyof typeof FLAddressChangeNewState];

export const FLAddressChangeNewState = {
  valid: "valid",
  expired: "expired",
  not_confirmable: "not_confirmable",
  confirmed: "confirmed",
} as const;

/**
 * The address on file's mail about an address change, its link minted at the hand-out into `stop.token_hashes`.
 *
 * On the person's own `account` way the link confirms or declines the change before the new mailbox is asked, and once
 * it confirmed, stops the change; on the lost-mailbox way it stops the change.
 */
export interface FLAddressChangeNoticeData {
  holder: FLAdminTier | null;
  kind: "address_change_notice";
  way: FLAddressChangeWay;
}

export type FLAddressChangePreviousState = (typeof FLAddressChangePreviousState)[keyof typeof FLAddressChangePreviousState];

export const FLAddressChangePreviousState = {
  release_open: "release_open",
  release_expired: "release_expired",
  open: "open",
  waiting_period: "waiting_period",
} as const;

/**
 * The stop recorded, and no new address.
 */
export interface FLAddressChangeStopResponse {
  address: string | null;
}

/**
 * One pass over the live changes whose step lapsed or whose waiting time ended; a pass the deadline cut leaves the rest due.
 */
export interface FLAddressChangeSweepResponse {
  /** @minimum 0 */
  discarded: number;
  /** @minimum 0 */
  effective: number;
  /** @minimum 0 */
  failed: number;
  removed: number;
}

export type FLAddressChangeValidHours = 24;

export type FLAddressChangeViewEndedSide = (typeof FLAddressChangeViewEndedSide)[keyof typeof FLAddressChangeViewEndedSide];

export const FLAddressChangeViewEndedSide = {
  new: "new",
  previous: "previous",
} as const;

/**
 * What either link opens once its change ended, for as long as its record is kept.
 */
export interface FLAddressChangeViewEnded {
  confirmed_on: string | null;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  ended_on: string;
  kind: FLAddressChangeEndKind;
  released_on: string | null;
  side: FLAddressChangeViewEndedSide;
  state: "ended";
  way: FLAddressChangeWay;
}

/**
 * What the new mailbox's link opens while the change stands.
 */
export interface FLAddressChangeViewNew {
  confirmed_on: string | null;
  effective_from: string | null;
  email: string | null;
  side: "new";
  state: FLAddressChangeNewState;
  way: FLAddressChangeWay;
}

/**
 * What the address on file's link opens: the step the change waits on, never whether the new mailbox could confirm it.
 */
export interface FLAddressChangeViewPrevious {
  effective_from: string | null;
  email: string | null;
  released_on: string | null;
  side: "previous";
  state: FLAddressChangePreviousState;
  way: FLAddressChangeWay;
}

export type FLAddressChangeWaitingPeriodDays = 7;

export interface FLAddressPayload {
  /**
   * @minLength 1
   * @maxLength 80
   */
  city: string;
  /** @maxLength 80 */
  district: string;
  /**
   * @maxLength 16
   * @pattern ^([0-9\-abcABC]+)?$
   */
  house_number: string;
  /**
   * @minLength 5
   * @maxLength 5
   * @pattern ^[0-9]{5}$
   */
  postcode: string;
  /**
   * @minLength 1
   * @maxLength 120
   */
  street: string;
}

export type FLAdminWindowHours = 24;

/**
 * One pupil a club fields in one match: on the pitch from the start, or on the bench.
 *
 * A null `spieler_id` names nobody: a pupil erased after the match was played, whose place in it stands.
 */
export interface FLAufstellungEntry {
  slot: number | null;
  spieler_id: string | null;
  starts: boolean;
}

export type FLSpielerRolle = (typeof FLSpielerRolle)[keyof typeof FLSpielerRolle];

export const FLSpielerRolle = {
  kapitaen: "kapitaen",
  co_kapitaen: "co_kapitaen",
} as const;

/**
 * One pupil of a line-up, as the base tier serves them; no record id.
 *
 * Where the entry names nobody, or the name is withheld, every field but `starts` and `slot` is null: a number or a
 * captaincy beside a nameless row would say who it is, while a spot on the pitch does not.
 */
export interface FLAufstellungEntryPublic {
  first_name: string | null;
  last_name: string | null;
  nummer: string | null;
  photo_id: string | null;
  rolle: FLSpielerRolle | null;
  slot: number | null;
  starts: boolean;
}

export type FLAufstellungFormation = (typeof FLAufstellungFormation)[keyof typeof FLAufstellungFormation];

export const FLAufstellungFormation = {
  "3-4-3": "3-4-3",
  "3-5-2": "3-5-2",
  "4-3-3": "4-3-3",
  "4-4-2": "4-4-2",
  "4-5-1": "4-5-1",
  "5-3-2": "5-3-2",
  "5-4-1": "5-4-1",
  ohne: "ohne",
} as const;

/**
 * The club's latest earlier line-up of the season that names a starter: its formation and its entries of the live squad.
 */
export interface FLAufstellungLast {
  formation: FLAufstellungFormation;
  spieler: FLAufstellungEntry[];
}

export type FLAufstellungPhase = (typeof FLAufstellungPhase)[keyof typeof FLAufstellungPhase];

export const FLAufstellungPhase = {
  open: "open",
  overdue: "overdue",
  locked: "locked",
} as const;

/**
 * What a team's read serves about a line-up: whether one is stored, and where the clock stands against its fixture's kick-off.
 *
 * Two facts and the instants it is due and locks at, never one combined state: a page calls a line-up due where it is
 * `open` with none stored, and overdue where the due mark has passed with none stored.
 */
export interface FLAufstellungMarks {
  due_at: string;
  locks_at: string;
  phase: FLAufstellungPhase;
  stored: boolean;
}

/**
 * A club's whole line-up for one fixture, written wholesale.
 */
export interface FLAufstellungPayload {
  formation: FLAufstellungFormation;
  /** @maxItems 60 */
  spieler: FLAufstellungEntry[];
  version: number | null;
}

/**
 * One club's line-up for the match and its formation, the named pupils in saved order and the nameless ones after them.
 */
export interface FLAufstellungPublic {
  formation: FLAufstellungFormation;
  spieler: FLAufstellungEntryPublic[];
}

/**
 * A fixture as a mail asking about it states it, its ground among the rest.
 */
export interface FLSpielMailAnsetzung {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  date: string;
  spielort: string | null;
  team1: string;
  team2: string;
  /** @pattern ^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$ */
  time: string;
}

/**
 * A club's one reminder that it has entered no line-up for a fixture: the pairing, the kick-off and the ground, and where it is entered.
 */
export interface FLAufstellungReminderData {
  ansetzung: FLSpielMailAnsetzung;
  due_at: string;
  kind: "aufstellung_reminder";
  saison_id: string;
  team: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
}

export type FLSpielerPosition = (typeof FLSpielerPosition)[keyof typeof FLSpielerPosition];

export const FLSpielerPosition = {
  Tor: "Tor",
  Abwehr: "Abwehr",
  Mittelfeld: "Mittelfeld",
  Angriff: "Angriff",
} as const;

/**
 * A pupil a line-up may name or names, as the club's own people read them: the whole surname, and what their squad row holds.
 *
 * Both names null where no record holds the pupil.
 */
export interface FLAufstellungSpieler {
  first_name: string | null;
  last_name: string | null;
  nummer: string | null;
  position: FLSpielerPosition | null;
  released_on: string | null;
  rolle: FLSpielerRolle | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieler_id: string;
}

export type FLSaisonStatus = (typeof FLSaisonStatus)[keyof typeof FLSaisonStatus];

export const FLSaisonStatus = {
  past: "past",
  active: "active",
  future: "future",
} as const;

export type FLSaisonPhase = (typeof FLSaisonPhase)[keyof typeof FLSaisonPhase];

export const FLSaisonPhase = {
  gruppenphase: "gruppenphase",
  achtelfinale: "achtelfinale",
  viertelfinale: "viertelfinale",
  halbfinale: "halbfinale",
  finale: "finale",
} as const;

export type FLSonderereignis = (typeof FLSonderereignis)[keyof typeof FLSonderereignis];

export const FLSonderereignis = {
  ausgefallen: "ausgefallen",
  nichtantreten_team1: "nichtantreten_team1",
  nichtantreten_team2: "nichtantreten_team2",
  abgebrochen: "abgebrochen",
  annulliert: "annulliert",
  spielverlust_team1: "spielverlust_team1",
  spielverlust_team2: "spielverlust_team2",
} as const;

/**
 * The venue as the public reads serve it: which ground, its current name and where to find it, without the rent.
 */
export interface FLSpielortFieldPublic {
  /** @minLength 1 */
  maps_query: string;
  /** @minLength 1 */
  name: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spielort_id: string;
}

export interface FLSpielberichtTeam {
  name: string;
  shorthand: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
}

/**
 * The fixture a line-up is for, as its screen states it, with the matchday the screen's lead names it by.
 */
export interface FLAufstellungSpiel {
  /** @minimum 1 */
  count_spieltage_in_phase: number;
  date: string | null;
  for_third_place: boolean;
  saison_id: string;
  saison_phase: FLSaisonPhase;
  sonderereignis: FLSonderereignis | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spiel_id: string;
  spielort: FLSpielortFieldPublic | null;
  /** @minimum 1 */
  spieltag_position: number;
  team1: FLSpielberichtTeam | null;
  team2: FLSpielberichtTeam | null;
  time: string | null;
}

/**
 * One club's line-up screen for one fixture: the squad to pick from, the stored line-up and what its save sends back.
 *
 * A finished season's line-up, which `saison_status` marks, is read-only.
 */
export interface FLAufstellungResponse {
  formation: FLAufstellungFormation | null;
  kader: FLAufstellungSpieler[];
  last: FLAufstellungLast | null;
  marks: FLAufstellungMarks | null;
  named: FLAufstellungSpieler[];
  saison_status: FLSaisonStatus;
  spiel: FLAufstellungSpiel;
  spieler: FLAufstellungEntry[];
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  version: number | null;
}

export type FLAufstellungStartersMax = 11;

/**
 * A stored line-up as the match editor states it per side: how many pupils it names, and how many of them start.
 */
export interface FLAufstellungSummary {
  /** @minimum 0 */
  count: number;
  /** @minimum 0 */
  starters: number;
}

/**
 * Each side's line-up, the one whose club the fixture fields there now, from one hour before kick-off.
 *
 * Null before then, and where none of that club's stands.
 */
export interface FLAufstellungenPublic {
  team1: FLAufstellungPublic | null;
  team2: FLAufstellungPublic | null;
}

export type FLAustrittType = (typeof FLAustrittType)[keyof typeof FLAustrittType];

export const FLAustrittType = {
  disqualifikation: "disqualifikation",
  rueckzug: "rueckzug",
} as const;

/**
 * How a team came to be out of one season, why, and from when.
 *
 * `reason` is free text and public -- it appears on the team's page, and this league publishes no
 * disciplinary code an enum could cite.
 */
export interface FLAustritt {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  date: string;
  /** @minLength 1 */
  reason: string;
  type: FLAustrittType;
}

/**
 * How a club left a season and from which day, never why.
 */
export interface FLAustrittDepartedWay {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  date: string;
  type: FLAustrittType;
}

/**
 * The departed club's own word that it is out of the season, to its confirmed seats and its pupils, owed at the write.
 */
export interface FLAustrittDepartedData {
  austritt: FLAustrittDepartedWay | null;
  kind: "austritt_departed";
  saison_id: string;
  team: string;
}

/**
 * A fixture as a mail lists it: its two sides in the fixture's order, its day and its hour where it holds them.
 */
export interface FLSpielMailEntry {
  date: string | null;
  team1: string;
  team2: string;
  time: string | null;
}

/**
 * An opponent's word that a club left the season, owed at the exit's own write: the fixtures left open between them.
 */
export interface FLAustrittNoticeData {
  kind: "austritt_notice";
  saison_id: string;
  /** @minItems 1 */
  spiele: FLSpielMailEntry[];
  team: string;
}

/**
 * The exit as an administrator writes it, the reason bounded once the whitespace at its edges is stripped.
 */
export interface FLAustrittPayload {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  date: string;
  /**
   * @minLength 1
   * @maxLength 500
   * @pattern ^[^\x00\v\f\u0085\u2028\u2029]*$
   */
  reason: string;
  type: FLAustrittType;
}

export type FLAuthFactor = (typeof FLAuthFactor)[keyof typeof FLAuthFactor];

export const FLAuthFactor = {
  passkey: "passkey",
  code: "code",
} as const;

/**
 * The ban's own notice, the one mail a ban does not stop.
 */
export interface FLBanData {
  ban_reason: string;
  barred_until_saison_id: string;
  kind: "ban";
}

export type FLBanDurationSaisons = 5;

/**
 * One ban as the list serves it.
 */
export interface FLBanListRow {
  /** @minLength 1 */
  address: string;
  /** @minLength 1 */
  ban_reason: string;
  /**
   * @minLength 4
   * @maxLength 4
   */
  barred_until_saison_id: string;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  created_at: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
}

/**
 * Every ban, newest first.
 */
export interface FLBanListResponse {
  ban_list: FLBanListRow[];
}

/**
 * A referee's one reminder that a match they officiated has no report yet: the match, and where its report is written.
 */
export interface FLBerichtReminderData {
  ansetzung: FLSpielMailAnsetzung;
  kind: "bericht_reminder";
  saison_id: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spiel_id: string;
}

export type FLBewerbungSeatState = (typeof FLBewerbungSeatState)[keyof typeof FLBewerbungSeatState];

export const FLBewerbungSeatState = {
  valid: "valid",
  confirmed: "confirmed",
  declined: "declined",
  expired: "expired",
} as const;

/**
 * One seat's confirmation bookkeeping as the triage reads it, without its link's hashes.
 */
export interface FLBewerbungConfirmation {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  declined_at: string | null;
  delivery: FLOutboxStatus | null;
  sent_at: string | null;
  state: FLBewerbungSeatState;
}

/**
 * The three seats' bookkeeping, each null where an erasure emptied the seat.
 */
export interface FLBewerbungConfirmations {
  ansprechperson: FLBewerbungConfirmation | null;
  stellvertretung: FLBewerbungConfirmation | null;
  trainer: FLBewerbungConfirmation | null;
}

/**
 * When this application was decided, and on a decline why.
 */
export interface FLBewerbungDecision {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  made_at: string;
  reason: string | null;
}

/**
 * The school's own estimate of its squad, which nothing checks afterwards.
 */
export interface FLBewerbungKader {
  expected_size: number;
  good_spieler: number;
}

/**
 * What a seat's person answered, as the team editor reads it: the day they confirmed and their two choices, never the evidence.
 */
export interface FLKontaktKenntnisnahmeAdmin {
  confirmed_at: string | null;
  media: boolean;
  scope: FLKontaktKenntnisnahmeScope;
}

/**
 * One seat's person as the team editor reads them.
 *
 * No birthdate: it is asked once for the age check, and no page of the administration shows it.
 */
export interface FLKontaktpersonAdmin {
  einwilligung: FLKontaktKenntnisnahmeAdmin;
  email: string;
  /** @minLength 1 */
  first_name: string;
  /** @minLength 1 */
  last_name: string;
  phone: string;
}

export type FLTrainerAlso = (typeof FLTrainerAlso)[keyof typeof FLTrainerAlso];

export const FLTrainerAlso = {
  ansprechperson: "ansprechperson",
  stellvertretung: "stellvertretung",
} as const;

/**
 * The three seats as the team editor reads them, nullable per seat as stored.
 */
export interface FLSaisonTeamKontakteAdmin {
  ansprechperson: FLKontaktpersonAdmin | null;
  stellvertretung: FLKontaktpersonAdmin | null;
  trainer: FLKontaktpersonAdmin | null;
  trainer_is_also: FLTrainerAlso | null;
}

export type FLSchulform = (typeof FLSchulform)[keyof typeof FLSchulform];

export const FLSchulform = {
  gymnasium_g8: "gymnasium_g8",
  gymnasium_g9: "gymnasium_g9",
  gesamtschule: "gesamtschule",
  privatschule_g8: "privatschule_g8",
  privatschule_g9: "privatschule_g9",
  oberstufengymnasium: "oberstufengymnasium",
  berufliches_gymnasium: "berufliches_gymnasium",
} as const;

/**
 * The club a new school proposes, in the shape acceptance will create it in.
 *
 * While the application is `submitted`, exactly one of this and `team_id` carries a value.
 */
export interface FLBewerbungSchule {
  address: FLAddress;
  /** @minLength 1 */
  full_name: string;
  schulform: FLSchulform | null;
  /** @minLength 1 */
  team_name: string;
  website_url: string | null;
}

export type FLBewerbungStatus = (typeof FLBewerbungStatus)[keyof typeof FLBewerbungStatus];

export const FLBewerbungStatus = {
  submitted: "submitted",
  accepted: "accepted",
  declined: "declined",
} as const;

/**
 * What kit the school already owns, and the colour it would like; never copied onto the team.
 */
export interface FLBewerbungTrikot {
  existing_set: string;
  wunschfarbe: FLTrikotFarbe;
}

/**
 * One school's application to play one season, as stored.
 */
export interface FLBewerbung {
  confirmations: FLBewerbungConfirmations;
  decision: FLBewerbungDecision | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  kader: FLBewerbungKader;
  kontakte: FLSaisonTeamKontakteAdmin;
  saison_id: string;
  schule: FLBewerbungSchule | null;
  status: FLBewerbungStatus;
  stufengroesse: number;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  submitted_at: string;
  team_id: string | null;
  trikot: FLBewerbungTrikot;
  version: number;
  wunschgegner: string | null;
}

/**
 * A decline, to one person of the application, with the administrator's reason verbatim.
 */
export interface FLBewerbungAbsageData {
  kind: "bewerbung_absage";
  reason: string;
  saison_id: string;
  /** @minItems 1 */
  seats: FLKontaktSeat[];
  team: string;
}

/**
 * The school's address, with the district required.
 */
export interface FLBewerbungAddressPayload {
  /**
   * @minLength 1
   * @maxLength 80
   */
  city: string;
  /**
   * @minLength 1
   * @maxLength 80
   */
  district: string;
  /**
   * @maxLength 16
   * @pattern ^([0-9\-abcABC]+)?$
   */
  house_number: string;
  /**
   * @minLength 5
   * @maxLength 5
   * @pattern ^[0-9]{5}$
   */
  postcode: string;
  /**
   * @minLength 1
   * @maxLength 120
   */
  street: string;
}

/**
 * One person's Widerspruch for one seat, which empties their seat: it carries nothing of them.
 */
export interface FLBewerbungEinwilligungDeclined {
  answer: "declined";
  /**
   * @minLength 1
   * @maxLength 128
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  token: string;
}

export type FLWhatsappTextVersion = "2026-12-whatsapp-2";

/**
 * A contact seat's two wordings: the WhatsApp switch and the media switch.
 */
export interface FLSeatTextVersions {
  media: FLMediaTextVersion;
  scope: FLWhatsappTextVersion;
}

/**
 * One person's consent for one seat: their own birthdate, their two choices and the wording they saw.
 */
export interface FLBewerbungEinwilligungGiven {
  answer: "given";
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  birth_date: string;
  media: boolean;
  text_versions: FLSeatTextVersions;
  /**
   * @minLength 1
   * @maxLength 128
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  token: string;
  whatsapp: boolean;
}

export type FLBewerbungEinwilligungViewAnsweredState =
  (typeof FLBewerbungEinwilligungViewAnsweredState)[keyof typeof FLBewerbungEinwilligungViewAnsweredState];

export const FLBewerbungEinwilligungViewAnsweredState = {
  confirmed: "confirmed",
  declined: "declined",
} as const;

/**
 * A link opened again after its person's consent or Widerspruch.
 */
export interface FLBewerbungEinwilligungViewAnswered {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  answered_at: string;
  state: FLBewerbungEinwilligungViewAnsweredState;
}

export type FLKontaktRow = (typeof FLKontaktRow)[keyof typeof FLKontaktRow];

export const FLKontaktRow = {
  open: "open",
  saison_past: "saison_past",
  exited: "exited",
} as const;

/**
 * A season row's link once its season ended or its club left: it takes a Widerspruch and no consent.
 */
export interface FLBewerbungEinwilligungViewSaisonPast {
  also_seat: FLKontaktSeat | null;
  name: string;
  record: "saison";
  row: FLKontaktRow;
  saison_id: string;
  schule: string;
  seat: FLKontaktSeat;
  state: "saison_past";
}

export type FLEinwilligungRecordKind = (typeof FLEinwilligungRecordKind)[keyof typeof FLEinwilligungRecordKind];

export const FLEinwilligungRecordKind = {
  bewerbung: "bewerbung",
  saison: "saison",
} as const;

/**
 * A standing link: the question, until its day, and the age bounds its answer is judged by.
 */
export interface FLBewerbungEinwilligungViewValid {
  also_seat: FLKontaktSeat | null;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  maximum_age: number;
  minimum_age: number;
  name: string;
  record: FLEinwilligungRecordKind;
  saison_id: string;
  schule: string;
  seat: FLKontaktSeat;
  state: "valid";
}

/**
 * Where an accepted application's club stands in the season, which the decision itself does not record.
 */
export interface FLBewerbungEntry {
  gruppe: FLGruppenNames;
  trikot_farbe: FLTrikotFarbe | null;
}

/**
 * One group an acceptance may name, and whether it has room.
 */
export interface FLBewerbungGruppeOffer {
  free: number;
  gruppe: FLGruppenNames;
}

/**
 * What an acceptance into one season would meet, so a caller offers what the write takes without deriving it.
 */
export interface FLBewerbungEntryOffer {
  gruppen: FLBewerbungGruppeOffer[];
  status: FLSaisonStatus;
  taken: FLTrikotFarbe[];
}

/**
 * One club as the public form offers it: its id and its name.
 */
export interface FLBewerbungSchuleOption {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /** @minLength 1 */
  name: string;
}

export type FLBewerbungWindowState = (typeof FLBewerbungWindowState)[keyof typeof FLBewerbungWindowState];

export const FLBewerbungWindowState = {
  running: "running",
  upcoming: "upcoming",
  closed: "closed",
  ended: "ended",
} as const;

/**
 * A season's application window as the form's page shows it.
 */
export interface FLBewerbungFormWindow {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  start: string;
  state: FLBewerbungWindowState;
}

/**
 * What one season's application form shows, whichever state its page takes.
 */
export interface FLBewerbungFormResponse {
  schulen: FLBewerbungSchuleOption[];
  taken: FLTrikotFarbe[];
  window: FLBewerbungFormWindow | null;
}

export interface FLBewerbungKaderPayload {
  /**
   * @minimum 1
   * @maximum 200
   */
  expected_size: number;
  /**
   * @minimum 0
   * @maximum 200
   */
  good_spieler: number;
}

export type FLBewerbungKontaktMinAgeYears = 16;

/**
 * The person a seat is to hold, who has agreed to nothing yet, and the `version` the page read the application at.
 */
export interface FLBewerbungKontaktSeatPayload {
  /**
   * @minLength 1
   * @maxLength 254
   */
  email: string;
  /**
   * @minLength 1
   * @maxLength 80
   * @pattern ^\s*\p{L}[\p{L}\p{M}\-\u2010\u2011\u2013'\u2019\u2018\u02bc\u00b4`.\s]*$
   */
  first_name: string;
  /**
   * @minLength 1
   * @maxLength 80
   * @pattern ^\s*\p{L}[\p{L}\p{M}\-\u2010\u2011\u2013'\u2019\u2018\u02bc\u00b4`.\s]*$
   */
  last_name: string;
  /** @pattern ^([+]?[ 0-9\-()./]{2,19}[0-9])$ */
  phone: string;
  /** @minimum 0 */
  version: number;
}

/**
 * A seat's address as the write left it; the link is owed there in the same write.
 */
export interface FLBewerbungKontaktSeatResponse {
  email: string;
}

/**
 * One of the three people, as a member of the public submits them, without a birthdate.
 */
export interface FLBewerbungKontaktpersonPayload {
  /**
   * @minLength 1
   * @maxLength 254
   */
  email: string;
  /**
   * @minLength 1
   * @maxLength 80
   * @pattern ^\s*\p{L}[\p{L}\p{M}\-\u2010\u2011\u2013'\u2019\u2018\u02bc\u00b4`.\s]*$
   */
  first_name: string;
  /**
   * @minLength 1
   * @maxLength 80
   * @pattern ^\s*\p{L}[\p{L}\p{M}\-\u2010\u2011\u2013'\u2019\u2018\u02bc\u00b4`.\s]*$
   */
  last_name: string;
  /** @pattern ^([+]?[ 0-9\-()./]{2,19}[0-9])$ */
  phone: string;
}

/**
 * The three people an application is reached through, all three required.
 */
export interface FLBewerbungKontaktePayload {
  ansprechperson: FLBewerbungKontaktpersonPayload;
  stellvertretung: FLBewerbungKontaktpersonPayload;
  trainer: FLBewerbungKontaktpersonPayload;
  trainer_is_also: FLTrainerAlso | null;
}

export type FLBewerbungLinkDataKind = (typeof FLBewerbungLinkDataKind)[keyof typeof FLBewerbungLinkDataKind];

export const FLBewerbungLinkDataKind = {
  bewerbung_confirmation: "bewerbung_confirmation",
  bewerbung_reminder: "bewerbung_reminder",
} as const;

/**
 * One person's confirmation link on an application: at its submission, a re-send, a correction or a reseat, or the one reminder.
 *
 * `seats` are every seat the link answers, two where the Trainer holds a second; the reminder's link joins the first.
 */
export interface FLBewerbungLinkData {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  kind: FLBewerbungLinkDataKind;
  name: string;
  saison_id: string;
  /** @minItems 1 */
  seats: FLKontaktSeat[];
}

/**
 * One application of a season's list, holding nothing of a person.
 */
export interface FLBewerbungListRow {
  duplicate: boolean;
  expected_kader: number;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  name: string;
  new_school: boolean;
  objected: boolean;
  seats_confirmed: number;
  shorthand: string | null;
  status: FLBewerbungStatus;
  stufengroesse: number;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  submitted_at: string;
  undeliverable: boolean;
  unmailed: boolean;
  version: number;
  wunschfarbe: FLTrikotFarbe;
  wunschgegner: string | null;
}

/**
 * A contact's Widerspruch, to the Ansprechperson, naming the seats it emptied.
 */
export interface FLBewerbungObjectionData {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  /** @minItems 1 */
  declined: FLKontaktSeat[];
  kind: "bewerbung_objection";
  saison_id: string;
  /** @minItems 1 */
  seats: FLKontaktSeat[];
}

/**
 * The club a new school proposes, bounded and stripped for the write.
 */
export interface FLBewerbungSchulePayload {
  address: FLBewerbungAddressPayload;
  /**
   * @minLength 1
   * @maxLength 120
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  full_name: string;
  schulform: FLSchulform;
  /**
   * @minLength 1
   * @maxLength 60
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  team_name: string;
  website_url: string | null;
}

/**
 * One application, with what an acceptance of it would meet.
 */
export interface FLBewerbungSingleResponse {
  bewerbung: FLBewerbung;
  duplicate: boolean;
  entry: FLBewerbungEntry | null;
  lapses_on: string | null;
  name: string;
  saison: FLBewerbungEntryOffer;
  seats_confirmed: number;
  shorthand: string | null;
}

export interface FLBewerbungTrikotPayload {
  /** @maxLength 500 */
  existing_set: string;
  wunschfarbe: FLTrikotFarbe;
}

/**
 * The application window open today, by the one rule the submission refuses on: the season it is for and its last day.
 *
 * Beside them the season's start and its registration's end, as its stages serve them, which an applying school plans by.
 */
export interface FLBewerbungWindow {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  end: string;
  registrierung_ends_on: string | null;
  saison_id: string;
  starts_at: string;
}

/**
 * An acceptance, to one person of the application, naming the seats they were entered for, with the administrator's note verbatim.
 */
export interface FLBewerbungZusageData {
  gruppe: FLGruppenNames;
  kind: "bewerbung_zusage";
  note: string | null;
  saison_id: string;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  saison_starts_on: string;
  /** @minItems 1 */
  seats: FLKontaktSeat[];
  shorthand: string;
  team: string;
  trikot_farbe: FLTrikotFarbe | null;
}

/**
 * The season's applications and what an acceptance would meet there.
 */
export interface FLBewerbungenAdminListResponse {
  bewerbungen: FLBewerbungListRow[];
  saison: FLBewerbungEntryOffer;
}

export type FLBookingResource = (typeof FLBookingResource)[keyof typeof FLBookingResource];

export const FLBookingResource = {
  spielort: "spielort",
  schiedsrichter: "schiedsrichter",
} as const;

export type FLCardColour = (typeof FLCardColour)[keyof typeof FLCardColour];

export const FLCardColour = {
  gelb: "gelb",
  gelb_rot: "gelb_rot",
  rot: "rot",
} as const;

/**
 * One person's confirmation bookkeeping as an administrator reads it.
 */
export interface FLConfirmation {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  sent_at: string;
}

export type FLConfirmationDeadlineDays = 14;

export type FLConfirmationState = (typeof FLConfirmationState)[keyof typeof FLConfirmationState];

export const FLConfirmationState = {
  valid: "valid",
  confirmed: "confirmed",
  expired: "expired",
} as const;

/**
 * A spent link, which opens nothing more: its deadline passed, or its record was decided or left the season.
 */
export const FLConfirmationViewExpiredValue = {
  state: "expired",
} as const;
export type FLConfirmationViewExpired = typeof FLConfirmationViewExpiredValue;

/**
 * Why the application was declined.
 */
export interface FLDeclineBewerbungPayload {
  /**
   * @minLength 1
   * @maxLength 1000
   * @pattern ^[^\x00\v\f\u0085\u2028\u2029]*$
   */
  reason: string;
  /** @minimum 0 */
  version: number;
}

/**
 * The moment of the newest report the page showed, so that a decline ends none nobody read.
 */
export interface FLDeclineReportPayload {
  newest: string;
}

/**
 * The one deletion notice, to a person who confirmed what went: an application's owed by a league write, an account's here.
 */
export interface FLDeletionNoticeData {
  kind: "deletion_notice";
  saison_id: string | null;
}

export type FLNameTextVersion = "2026-12-name-2";

export type FLNameKaderWebsiteTextVersion = "2026-11-name-kader-1";

export type FLEinwilligungTextVersion =
  FLWhatsappTextVersion | FLNameTextVersion | FLNameKaderTextVersion | FLNameKaderWebsiteTextVersion | FLMediaTextVersion;

export type FLWithdrawalChoice = (typeof FLWithdrawalChoice)[keyof typeof FLWithdrawalChoice];

export const FLWithdrawalChoice = {
  name: "name",
  whatsapp: "whatsapp",
  media: "media",
} as const;

/**
 * The address a mail came from and what it withdraws, which an administrator enters: it withholds and never grants.
 */
export interface FLEinwilligungWithdrawalPayload {
  /** @minItems 1 */
  choices: FLWithdrawalChoice[];
  /**
   * Its domain, after the last `@`, in ASCII alone, an international one in punycode; else `email_not_accepted`.
   * @maxLength 254
   * @pattern @
   */
  email: string;
}

/**
 * Per kind of record at the address, the choices the entry ends there, empty where it ends none; never a record itself.
 */
export interface FLEinwilligungWithdrawalReport {
  bewerbung_seats: FLWithdrawalChoice[];
  kontakt_seats: FLWithdrawalChoice[];
  registrierungen: FLWithdrawalChoice[];
  schiedsrichter: FLWithdrawalChoice[];
  spieler: FLWithdrawalChoice[];
}

/**
 * One mailbox, in the body: an address on a path or in a query reaches the edge's access line.
 */
export interface FLEmailPayload {
  /**
   * @minLength 1
   * @maxLength 254
   */
  email: string;
}

export type FLErasedActorMarker = "ERASED";

/**
 * The mailbox an erasure or its counts are looked up by.
 */
export interface FLErasureAddressPayload {
  /**
   * Its domain, after the last `@`, in ASCII alone, an international one in punycode; else `email_not_accepted`.
   * @maxLength 254
   * @pattern @
   */
  email: string;
}

/**
 * The mailbox, and the reference to the request the erasure answers, free text the log's row keeps.
 */
export interface FLErasurePayload {
  /**
   * Its domain, after the last `@`, in ASCII alone, an international one in punycode; else `email_not_accepted`.
   * @maxLength 254
   * @pattern @
   */
  email: string;
  /**
   * @minLength 1
   * @maxLength 200
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  reason: string;
}

/**
 * One pass of the season-after rule: what it erased and whom it passed over; a pass the deadline cut leaves the rest due.
 */
export interface FLErasureSweepResponse {
  completed_saison_id: string | null;
  failed: number;
  registrierungen: number;
  saison_spieler: number;
  skipped: number;
  spieler: number;
}

/**
 * What the administrator's erasure of one address reaches, counted and never named, so the confirmation shows no person.
 */
export interface FLErasureViewResponse {
  /** @minimum 0 */
  address_change: number;
  /** @minimum 0 */
  bewerbung_seats: number;
  /** @minimum 0 */
  grants: number;
  /** @minimum 0 */
  kontakt_seats: number;
  /** @minimum 0 */
  registrierungen: number;
  /** @minimum 0 */
  schiedsrichter: number;
  /** @minimum 0 */
  spiele: number;
  /** @minimum 0 */
  spieler: number;
}

export type FLRefusedFieldIn = (typeof FLRefusedFieldIn)[keyof typeof FLRefusedFieldIn];

export const FLRefusedFieldIn = {
  body: "body",
  query: "query",
  path: "path",
  header: "header",
  cookie: "cookie",
} as const;

export type FLRefusedFieldCtx = { [key: string]: Bound };

export interface FLRefusedField {
  ctx: FLRefusedFieldCtx;
  in: FLRefusedFieldIn;
  kind: string;
  path: (string | number)[];
}

/**
 * Every refusal's one body, whatever its status, in the shape of RFC 9457's problem details.
 *
 * Its members are this API's own extensions alone: a client words a refusal from its code, so no
 * `type`, `title` or `detail` carries English a visitor would read.
 */
export interface FLFailureBody {
  error_code: Code;
  fields: FLRefusedField[];
  trace_id: string;
}

export type FLFetchTimeoutMs = 15000;

export type FLGrantChange = (typeof FLGrantChange)[keyof typeof FLGrantChange];

export const FLGrantChange = {
  granted: "granted",
  revoked: "revoked",
  handover: "handover",
  address: "address",
} as const;

export type FLGrantNoticeStage = (typeof FLGrantNoticeStage)[keyof typeof FLGrantNoticeStage];

export const FLGrantNoticeStage = {
  started: "started",
  withdrawn: "withdrawn",
  completed: "completed",
} as const;

/**
 * One step of what changes who holds the administration, as every holder in effect and the person named are told it.
 */
export interface FLGrantData {
  address: string | null;
  change: FLGrantChange;
  concerned: boolean;
  effective_from: string | null;
  kind: "grant";
  new_address: string | null;
  owner: boolean;
  stage: FLGrantNoticeStage;
}

export interface FLGrantHandoverPassResponse {
  /** @minimum 0 */
  handed_over: number;
}

/**
 * The address a removal or a withdrawal took the grant from, as the sign-in folds it.
 */
export interface FLGrantRemovedResponse {
  address: string;
}

/**
 * One grant as the list serves it.
 */
export interface FLGrantRow {
  address: string;
  admin_tier: FLAdminTier;
  effective_from: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  owner_from: string | null;
}

export type FLGrantWaitHours = 24;

/**
 * Every grant, never in part, a waiting addition among them.
 */
export interface FLGrantsListResponse {
  grants: FLGrantRow[];
}

/**
 * One team's live link as it is served: never its hash.
 */
export interface FLInvitation {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  sent_at: string | null;
}

/**
 * A team's registration link, to one confirmed contact seat, for the pupils to register through.
 */
export interface FLInvitationData {
  kind: "invitation";
  replaces_mailed_link: boolean;
  saison_id: string;
  team: string;
}

export type FLInvitationSkipReason = (typeof FLInvitationSkipReason)[keyof typeof FLInvitationSkipReason];

export const FLInvitationSkipReason = {
  austritt_entered: "austritt_entered",
  no_kontakt_block: "no_kontakt_block",
  no_confirmed_kontaktperson: "no_confirmed_kontaktperson",
  already_sent: "already_sent",
} as const;

/**
 * One team's registration link, and what the season's press would do for the team today.
 */
export interface FLInvitationLinkRow {
  has_link: boolean;
  sent_at: string | null;
  skipped: FLInvitationSkipReason | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  /** @minLength 1 */
  team_name: string;
}

/**
 * The team's live link, to be mailed to its confirmed seats.
 */
export interface FLInvitationMailPayload {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  invitation_id: string;
}

/**
 * How many the team's live link is owed to: its confirmed seats, one per stored address, 0 where nobody confirmed.
 */
export interface FLInvitationMailResponse {
  /** @minimum 0 */
  mailed: number;
}

/**
 * A freshly minted registration link, and the only answer that ever carries its raw value: no later read recovers it.
 */
export interface FLInvitationMintResponse {
  /** @minLength 1 */
  token: string;
}

export type FLSpielerStufe = (typeof FLSpielerStufe)[keyof typeof FLSpielerStufe];

export const FLSpielerStufe = {
  E1: "E1",
  E2: "E2",
  Q1: "Q1",
  Q2: "Q2",
  Q3: "Q3",
  Q4: "Q4",
} as const;

/**
 * What an invite's holder is told before they type anything, and the bounds the form is held to.
 */
export interface FLInvitationViewResponse {
  allowed_stufen: FLSpielerStufe[];
  kader_free: boolean;
  nachnominierung: boolean;
  registrierung_ends_on: string | null;
  running: boolean;
  saison_id: string;
  saison_status: FLSaisonStatus;
  /** @minLength 1 */
  schule: string;
  /** @minLength 1 */
  team: string;
  team_entered: boolean;
}

/**
 * How the season's press came out, counted in teams; a team it skipped is counted in neither.
 */
export interface FLInvitationsMailResponse {
  /** @minimum 0 */
  failed: number;
  /** @minimum 0 */
  mailed: number;
}

export type FLKaderNoticeDataKind = (typeof FLKaderNoticeDataKind)[keyof typeof FLKaderNoticeDataKind];

export const FLKaderNoticeDataKind = {
  kader_admitted: "kader_admitted",
  kader_retired: "kader_retired",
} as const;

/**
 * A pupil's word that a club's squad holds them, admitted or brought back, or that they were ausgetragen from it.
 */
export interface FLKaderNoticeData {
  kind: FLKaderNoticeDataKind;
  released: boolean;
  saison_id: string;
  team: string;
}

/**
 * A team's word that the league released pupils of its squad, to one confirmed contact seat, owed at the release.
 */
export interface FLKaderReleaseData {
  /** @minimum 1 */
  count: number;
  kind: "kader_released";
  saison_id: string;
  team: string;
}

/**
 * One squad row as its team's seat holder reads it, the surname whole and no address or telephone number.
 */
export interface FLKaderRow {
  /** @minLength 1 */
  first_name: string;
  inactive_since: string | null;
  is_nachnominiert: boolean;
  last_name: string | null;
  nummer: string | null;
  nummer_double: boolean;
  position: FLSpielerPosition | null;
  released_on: string | null;
  rolle: FLSpielerRolle | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieler_id: string;
  stufe: FLSpielerStufe | null;
  version: number;
}

/**
 * A squad's rows counted against `max_kader_size`, as the admission counts them, and that cap.
 */
export interface FLKaderRoom {
  cap: number;
  size: number;
}

/**
 * A team's squad for one season, live and ausgetragen rows alike, with the Stufen the season's rules offer.
 */
export interface FLKaderResponse {
  /** @minItems 1 */
  allowed_stufen: FLSpielerStufe[];
  kader: FLKaderRow[];
  kader_room: FLKaderRoom;
}

/**
 * A pupil whose live squad row the league has not released.
 */
export interface FLKaderWaitingRow {
  /** @minLength 1 */
  first_name: string;
  is_nachnominiert: boolean;
  last_name: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieler_id: string;
  stufe: FLSpielerStufe | null;
}

/**
 * The penalty shoot-out that settled a level fixture: the side with more goals in it won.
 */
export interface FLSpielElfmeterschiessen {
  /** @minimum 0 */
  team1: number;
  /** @minimum 0 */
  team2: number;
}

/**
 * The referee as the public reads serve it: a forename and a surname initial where they consented, else no name.
 *
 * Neither the payment, the referee's id nor the consent deciding the name is served: the name is the answer.
 */
export interface FLSpielSchiedsrichterFieldPublic {
  name: string | null;
}

/**
 * One side as a read serves it: its club's name, shorthand and group in the season, its logo, and its exit.
 */
export interface FLSpielTeamFieldJoined {
  exited: FLAustrittType | null;
  gruppe: FLGruppenNames;
  logo_id: string | null;
  /** @minLength 1 */
  name: string;
  /** @pattern ^[A-Z]{3}$ */
  shorthand: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  tore: number | null;
}

export type FLSpielQuelleGruppeType = (typeof FLSpielQuelleGruppeType)[keyof typeof FLSpielQuelleGruppeType];

export const FLSpielQuelleGruppeType = {
  gruppe: "gruppe",
} as const;

/**
 * A slot fed by the group phase: the team finishing `platz` in `gruppe`.
 */
export interface FLSpielQuelleGruppe {
  gruppe: FLGruppenNames;
  /** @exclusiveMinimum 0 */
  platz: number;
  type: FLSpielQuelleGruppeType;
}

export type FLSpielQuelleSpielAusgang = (typeof FLSpielQuelleSpielAusgang)[keyof typeof FLSpielQuelleSpielAusgang];

export const FLSpielQuelleSpielAusgang = {
  sieger: "sieger",
  verlierer: "verlierer",
} as const;

export type FLSpielQuelleSpielType = (typeof FLSpielQuelleSpielType)[keyof typeof FLSpielQuelleSpielType];

export const FLSpielQuelleSpielType = {
  spiel: "spiel",
} as const;

/**
 * A slot fed by an earlier fixture: the side that came out of match `spiel_nr` as `ausgang`.
 */
export interface FLSpielQuelleSpiel {
  ausgang: FLSpielQuelleSpielAusgang;
  /** @exclusiveMinimum 0 */
  spiel_nr: number;
  type: FLSpielQuelleSpielType;
}

export type FLSpielQuelle = FLSpielQuelleGruppe | FLSpielQuelleSpiel;

/**
 * One fixture as the public reads serve it, each side with its club's standing in the season.
 *
 * The referee is served only once they accepted the fixture as it stands, or where the booking names nobody.
 */
export interface FLSpielJoined {
  ansetzung_confirmed: boolean | null;
  date: string | null;
  elfmeterschiessen: FLSpielElfmeterschiessen | null;
  ergebnis: string | null;
  for_third_place: boolean;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /**
   * @minLength 4
   * @maxLength 4
   */
  saison_id: string;
  saison_phase: FLSaisonPhase;
  schiedsrichter: FLSpielSchiedsrichterFieldPublic | null;
  sonderereignis: FLSonderereignis | null;
  /** @exclusiveMinimum 0 */
  spiel_nr: number;
  spielort: FLSpielortFieldPublic | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieltag_id: string;
  team1: FLSpielTeamFieldJoined | null;
  team1_quelle: FLSpielQuelle | null;
  team2: FLSpielTeamFieldJoined | null;
  team2_quelle: FLSpielQuelle | null;
  time: string | null;
}

/**
 * One matchday as the Spielplan shows it, holding its matches in the order the draw numbered them, and its byes.
 */
export interface FLSpielplanSpieltag {
  byes: string[];
  end: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /** @minimum 1 */
  position: number;
  /**
   * @minLength 4
   * @maxLength 4
   */
  saison_id: string;
  saison_phase: FLSaisonPhase;
  spiele: FLSpielJoined[];
  start: string | null;
  version: number;
}

/**
 * A season's knockout matchdays in the order they are played, each holding its matches.
 *
 * A side whose club is not yet known is null, and its `quelle` says where it comes from.
 */
export interface FLKoRundeResponse {
  spieltage: FLSpielplanSpieltag[];
}

export type FLKontaktEmailMaxLength = 254;

/**
 * One person an administrator seated on a team's season row, asked to confirm.
 */
export interface FLKontaktLinkData {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  kind: "kontakt_confirmation";
  name: string;
  saison_id: string;
  schule: string;
  /** @minItems 1 */
  seats: FLKontaktSeat[];
}

export interface FLKontaktPayload {
  /**
   * @minLength 1
   * @maxLength 254
   */
  email: string;
  phone: string | null;
}

/**
 * The person one seat is to hold, on the row's `version` the dialog read, who has agreed to nothing yet.
 */
export interface FLKontaktSeatPayload {
  /**
   * @minLength 1
   * @maxLength 254
   */
  email: string;
  /**
   * @minLength 1
   * @maxLength 80
   * @pattern ^\s*\p{L}[\p{L}\p{M}\-\u2010\u2011\u2013'\u2019\u2018\u02bc\u00b4`.\s]*$
   */
  first_name: string;
  /**
   * @minLength 1
   * @maxLength 80
   * @pattern ^\s*\p{L}[\p{L}\p{M}\-\u2010\u2011\u2013'\u2019\u2018\u02bc\u00b4`.\s]*$
   */
  last_name: string;
  /** @pattern ^([+]?[ 0-9\-()./]{2,19}[0-9])$ */
  phone: string;
  trainer_is_also?: FLTrainerAlso | null;
  /** @minimum 0 */
  version: number;
}

/**
 * Where the seat write's link went.
 */
export interface FLKontaktSeatResponse {
  email: string | null;
}

/**
 * What a fixture is awarded when one side does not appear, as both sides' goals rather than a margin.
 *
 * An award names a winner: the side that turned up scores more goals than the side the forfeit goes against.
 */
export interface FLSaisonForfeitErgebnis {
  /** @minimum 0 */
  sieger_tore: number;
  /** @minimum 0 */
  verlierer_tore: number;
}

/**
 * A club on the landing's opening match or on a season's podium, under the name and shorthand it plays the season under.
 */
export interface FLLandingSide {
  name: string;
  shorthand: string;
}

/**
 * The season's opening match: when it is set to start, in Berlin wall time, its two sides and its Spieltag's `position`.
 *
 * A side is null while its slot is empty, as a match's own sides are.
 */
export interface FLLandingOpeningSpiel {
  /**
   * Its kick-off as an instant, which the countdown counts to.
   *
   * Null where it holds no time, and the countdown then counts to the season's start.
   */
  readonly anpfiff_at: string | null;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  date: string;
  sonderereignis: FLSonderereignis | null;
  /** @minimum 1 */
  spieltag_position: number;
  team1: FLLandingSide | null;
  team2: FLLandingSide | null;
  time: string | null;
}

export type FLSaisonPointsUnentschiedenKind = (typeof FLSaisonPointsUnentschiedenKind)[keyof typeof FLSaisonPointsUnentschiedenKind];

export const FLSaisonPointsUnentschiedenKind = {
  unentschieden: "unentschieden",
} as const;

/**
 * A season whose level group match stands as an `Unentschieden`: what a win, a draw and a loss are worth.
 */
export interface FLSaisonPointsUnentschieden {
  /** @minimum 0 */
  draw_points: number;
  kind: FLSaisonPointsUnentschiedenKind;
  /** @minimum 0 */
  loss_points: number;
  /** @exclusiveMinimum 0 */
  win_points: number;
}

export type FLSaisonPointsElfmeterschiessenKind =
  (typeof FLSaisonPointsElfmeterschiessenKind)[keyof typeof FLSaisonPointsElfmeterschiessenKind];

export const FLSaisonPointsElfmeterschiessenKind = {
  elfmeterschiessen: "elfmeterschiessen",
} as const;

/**
 * A season whose level group match goes to an `Elfmeterschießen`: what a win, either end of the shoot-out and a loss are worth.
 *
 * No draw stands in such a season, so it holds no draw's worth.
 */
export interface FLSaisonPointsElfmeterschiessen {
  /** @minimum 0 */
  elfmeterschiessen_loss_points: number;
  /** @minimum 0 */
  elfmeterschiessen_win_points: number;
  kind: FLSaisonPointsElfmeterschiessenKind;
  /** @minimum 0 */
  loss_points: number;
  /** @exclusiveMinimum 0 */
  win_points: number;
}

export type FLSaisonPoints = FLSaisonPointsUnentschieden | FLSaisonPointsElfmeterschiessen;

/**
 * One club of a season as the Teams page lists it: the name and shorthand it plays this season under.
 */
export interface FLSaisonTeamEntry {
  austritt_type: FLAustrittType | null;
  gruppe: FLGruppenNames;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  logo_id: string | null;
  /** @minLength 1 */
  name: string;
  /** @pattern ^[A-Z]{3}$ */
  shorthand: string;
}

/**
 * Until the countdown's instant: its opening match, the earliest dated group match, null while none is.
 *
 * That instant is the opening match's `anpfiff_at`, and `starts_at` where none stands.
 */
export interface FLLandingBeforeStart {
  forfeit_ergebnis: FLSaisonForfeitErgebnis;
  id: string;
  opening_spiel: FLLandingOpeningSpiel | null;
  points: FLSaisonPoints;
  starts_at: string;
  state: "before_start";
  teams: FLSaisonTeamEntry[];
}

/**
 * The league's four figures over every season but a planned one, counted on every read and never stored.
 *
 * `count_saisons` is those seasons; `count_schulen` the clubs that took part in any of them, each counted once;
 * `count_spiele` every match of any phase the Tabelle would count, one carrying an `ergebnis`, a forfeit among them;
 * `count_tore` both sides' goals summed over the same matches, a forfeit's awarded goals among them, a shoot-out's never.
 */
export interface FLLandingCounts {
  /** @minimum 0 */
  count_saisons: number;
  /** @minimum 0 */
  count_schulen: number;
  /** @minimum 0 */
  count_spiele: number;
  /** @minimum 0 */
  count_tore: number;
}

/**
 * Once the final has its winner and nothing of the Finale is left to play: places one to four in their order.
 */
export interface FLLandingDecided {
  forfeit_ergebnis: FLSaisonForfeitErgebnis;
  id: string;
  /**
   * @minItems 4
   * @maxItems 4
   */
  podium: [FLLandingSide | null, FLLandingSide | null, FLLandingSide | null, FLLandingSide | null];
  points: FLSaisonPoints;
  starts_at: string;
  state: "decided";
  teams: FLSaisonTeamEntry[];
}

/**
 * From the countdown's instant: two matches where the season has two, each side nearest first.
 *
 * A latest result and a next match where both exist, else two of the side that has them.
 */
export interface FLLandingRunning {
  forfeit_ergebnis: FLSaisonForfeitErgebnis;
  id: string;
  points: FLSaisonPoints;
  recent: FLSpielJoined[];
  starts_at: string;
  state: "running";
  teams: FLSaisonTeamEntry[];
  upcoming: FLSpielJoined[];
}

/**
 * The landing's facts: the season the site is on, null for a league that has none, an open window, and the league's figures.
 */
export interface FLLandingResponse {
  bewerbung_opens_on: string | null;
  bewerbung_window: FLBewerbungWindow | null;
  counts: FLLandingCounts;
  saison: FLLandingBeforeStart | FLLandingRunning | FLLandingDecided | null;
}

export type FLMailTimeoutMs = 15000;

export type FLMailboxAnchorRetentionHours = 1;

/**
 * The stored person a confirmed registration's address resolves to, named so the team can be asked whether it is the same one.
 */
export interface FLRegistrierungPerson {
  deviates_from: boolean;
  /** @minLength 1 */
  first_name: string;
  last_name: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieler_id: string;
}

/**
 * One pending registration as the team deciding it reads it.
 */
export interface FLOpenRegistrierung {
  admissible: boolean;
  /** @minLength 1 */
  first_name: string;
  in_kader: boolean;
  is_nachnominiert: boolean;
  kader_full: boolean;
  /** @minLength 1 */
  last_name: string;
  nummer: string | null;
  nummer_double: boolean;
  person: FLRegistrierungPerson | null;
  position: FLSpielerPosition | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  registrierung_id: string;
  stufe: FLSpielerStufe | null;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  submitted_at: string;
}

/**
 * One team's pending registrations for one season, newest first.
 */
export interface FLOpenRegistrierungenResponse {
  kader_room: FLKaderRoom;
  registrierungen: FLOpenRegistrierung[];
  saison_id: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
}

/**
 * One delivery event about a message the provider accepted, named by the row the message was sent from.
 */
export interface FLOutboxEventPayload {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  state: FLOutboxDeliveryState;
}

/**
 * Whether the event reached a row; false where no row has the id, or the row's state may not follow into it.
 *
 * False rather than a refusal: the provider repeats a settled event for hours if anything but a success answers it.
 */
export interface FLOutboxEventResponse {
  applied: boolean;
}

export const FLSignInCodeDataValue = {
  kind: "sign_in_code",
} as const;
export type FLSignInCodeData = typeof FLSignInCodeDataValue;

export type FLPasskeyDataKind = (typeof FLPasskeyDataKind)[keyof typeof FLPasskeyDataKind];

export const FLPasskeyDataKind = {
  passkey_added: "passkey_added",
  passkey_erased: "passkey_erased",
} as const;

export interface FLPasskeyData {
  instant: string;
  kind: FLPasskeyDataKind;
}

/**
 * The club a person is named with, by its name on that season's row or on the application, and the season.
 */
export interface FLWithdrawalNoticeSeat {
  saison_id: string;
  team: string;
}

export type FLWithdrawalNoticeChoice = (typeof FLWithdrawalNoticeChoice)[keyof typeof FLWithdrawalNoticeChoice];

export const FLWithdrawalNoticeChoice = {
  name: "name",
  whatsapp: "whatsapp",
  media: "media",
} as const;

/**
 * Every holder's word that a person ended a consent a holder carries out by hand.
 */
export interface FLWithdrawalNoticeData {
  erased: boolean;
  kind: "withdrawal_notice";
  name: string;
  phone: string | null;
  seat: FLWithdrawalNoticeSeat | null;
  /** @minItems 1 */
  withdrawn: FLWithdrawalNoticeChoice[];
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  withdrawn_on: string;
}

/**
 * A referee's confirmation link, owed by their entry, a corrected address, a re-send or their return.
 */
export interface FLSchiedsrichterConfirmationData {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  kind: "schiedsrichter_confirmation";
  team: string | null;
}

export type FLSpielRequestDataKind = (typeof FLSpielRequestDataKind)[keyof typeof FLSpielRequestDataKind];

export const FLSpielRequestDataKind = {
  spiel_request: "spiel_request",
  spiel_reminder: "spiel_reminder",
} as const;

/**
 * A fixture's slot as a mail names it: its two sides in the fixture's order, its day and its hour.
 */
export interface FLSpielMailAppointment {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  date: string;
  team1: string;
  team2: string;
  /** @pattern ^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$ */
  time: string;
}

/**
 * A club's request to confirm a fixture, or the reminder of it, each leading to the club's own pages.
 */
export interface FLSpielRequestData {
  ansetzung: FLSpielMailAnsetzung;
  asked_again: boolean;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  kind: FLSpielRequestDataKind;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  kostenbeitrag_due_on: string;
  kostenbeitrag_mietpreis: number;
  kostenbeitrag_payment: number | null;
  moved_from: FLSpielMailAppointment | null;
  saison_id: string;
  spiel_nr: number;
  team: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
}

/**
 * A club's share of a fixture's costs after a change, its half of the booked referee's fee included.
 */
export interface FLSpielKostenbeitragData {
  ansetzung: FLSpielMailAnsetzung;
  kind: "spiel_kostenbeitrag";
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  kostenbeitrag_due_on: string;
  kostenbeitrag_mietpreis: number;
  kostenbeitrag_payment: number;
  spiel_nr: number;
  team: string;
}

/**
 * A referee's word that they are booked onto a fixture, which they answer on their own panel.
 */
export interface FLSpielEinteilungData {
  ansetzung: FLSpielMailAnsetzung;
  kind: "spiel_einteilung";
  moved_from: FLSpielMailAppointment | null;
  payment: number;
}

/**
 * A party's word that a fixture left the slot it was asked about or last told of, owed where no request about its new slot goes now.
 *
 * Where the new slot is asked at once, the request about it carries the move instead.
 */
export interface FLSpielMovedData {
  appointment: FLSpielMailAppointment;
  kind: "spiel_moved";
  moved_to: FLSpielMailAnsetzung | null;
  stays: boolean;
}

export type FLSpielNoticeEvent = (typeof FLSpielNoticeEvent)[keyof typeof FLSpielNoticeEvent];

export const FLSpielNoticeEvent = {
  ausgefallen: "ausgefallen",
  annulliert: "annulliert",
  nichtantreten_team1: "nichtantreten_team1",
  nichtantreten_team2: "nichtantreten_team2",
} as const;

/**
 * A party's word that a fixture it was asked about will not be played: the slot it was asked about or last told of, and the event.
 */
export interface FLSpielNoticeData {
  appointment: FLSpielMailAppointment;
  kind: "spiel_cancelled";
  sonderereignis: FLSpielNoticeEvent;
}

/**
 * A party's word that a fixture whose call-off it was told of takes place after all: the slot it holds now.
 *
 * It promises no later mail: whether the slot is asked about again is the mint's to judge.
 */
export interface FLSpielReinstatedData {
  appointment: FLSpielMailAppointment;
  kind: "spiel_reinstated";
}

/**
 * A referee's word that they were taken off a fixture after being told of it: the slot they were told of.
 */
export interface FLSpielEinteilungLiftedData {
  appointment: FLSpielMailAppointment;
  kind: "spiel_einteilung_lifted";
}

/**
 * A club's word that the league kept the date it declined and proposed another for: the slot that stands.
 */
export interface FLSpielVorschlagDiscardedData {
  appointment: FLSpielMailAppointment;
  kind: "spiel_vorschlag_discarded";
}

/**
 * One count per side, in the fixture's order.
 */
export interface FLSpielMailPair {
  team1: number;
  team2: number;
}

/**
 * A result as a mail states it: the goals, and the shoot-out where one decided a level match.
 */
export interface FLSpielMailErgebnis {
  elfmeterschiessen: FLSpielMailPair | null;
  tore: FLSpielMailPair;
}

export type FLSpielSide = (typeof FLSpielSide)[keyof typeof FLSpielSide];

export const FLSpielSide = {
  team1: "team1",
  team2: "team2",
} as const;

/**
 * A club's word that the league declared a match it played lost for one side, owed to both clubs as the event arrives.
 */
export interface FLSpielAwardedData {
  after: FLSpielMailErgebnis;
  before: FLSpielMailErgebnis | null;
  kind: "spiel_awarded";
  lost_by: FLSpielSide;
  spiel: FLSpielMailEntry;
  spiel_nr: number;
}

/**
 * A club's word that a save deleted its match's result, a change to an earlier match having changed who plays it.
 */
export interface FLSpielErgebnisVoidedData {
  caused_by_spiel_nr: number;
  kind: "spiel_ergebnis_voided";
  spiel: FLSpielMailEntry;
  spiel_nr: number;
  voided: FLSpielMailErgebnis | null;
}

/**
 * A pupil's confirmation link, owed by the submission or a corrected address.
 */
export interface FLRegistrierungLinkData {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  kind: "registrierung_confirmation";
  saison_id: string;
  team: string;
}

export type FLRegistrierungDecisionReason = "other_person";

/**
 * A team's decline, to a pupil whose address was confirmed.
 */
export interface FLRegistrierungAbsageData {
  kind: "registrierung_absage";
  reason: FLRegistrierungDecisionReason | null;
  saison_id: string;
  team: string;
}

export type FLReportDataStage = (typeof FLReportDataStage)[keyof typeof FLReportDataStage];

export const FLReportDataStage = {
  received: "received",
  removed: "removed",
  kept: "kept",
} as const;

/**
 * One step of a picture's report, as the person who reported it is told it.
 */
export interface FLReportData {
  kind: "report";
  stage: FLReportDataStage;
}

export type FLReportReason = (typeof FLReportReason)[keyof typeof FLReportReason];

export const FLReportReason = {
  person: "person",
  sexual: "sexual",
  abuse: "abuse",
  other: "other",
} as const;

/**
 * The owner's word that a picture was reported, naming neither the picture nor the reporter.
 */
export interface FLReportNoticeData {
  kind: "report_notice";
  reason: FLReportReason;
}

export type FLPictureRemovedDataObject = (typeof FLPictureRemovedDataObject)[keyof typeof FLPictureRemovedDataObject];

export const FLPictureRemovedDataObject = {
  photo: "photo",
  logo: "logo",
} as const;

/**
 * A pupil's own photo or a club's logo the administration removed, with the reason its person is owed.
 */
export interface FLPictureRemovedData {
  kind: "picture_removed";
  object: FLPictureRemovedDataObject;
  reason: FLReportReason;
}

/**
 * One owed mail a claim hands out, server to server alone: it names its recipient and may carry a live link or secret.
 */
export interface FLOutboxHandout {
  /** @minimum 1 */
  attempt: number;
  data:
    | FLSignInCodeData
    | FLPasskeyData
    | FLAccountErasureData
    | FLBanData
    | FLGrantData
    | FLWithdrawalNoticeData
    | FLAddressChangeLinkData
    | FLAddressChangeNoticeData
    | FLAddressChangeEffectiveData
    | FLAddressChangeDiscardedData
    | FLSchiedsrichterConfirmationData
    | FLSpielRequestData
    | FLSpielKostenbeitragData
    | FLSpielEinteilungData
    | FLSpielMovedData
    | FLSpielNoticeData
    | FLSpielReinstatedData
    | FLSpielEinteilungLiftedData
    | FLSpielVorschlagDiscardedData
    | FLAufstellungReminderData
    | FLBerichtReminderData
    | FLSpielAwardedData
    | FLSpielErgebnisVoidedData
    | FLAustrittNoticeData
    | FLAustrittDepartedData
    | FLRegistrierungLinkData
    | FLRegistrierungAbsageData
    | FLKaderNoticeData
    | FLKaderReleaseData
    | FLInvitationData
    | FLBewerbungLinkData
    | FLBewerbungZusageData
    | FLBewerbungAbsageData
    | FLDeletionNoticeData
    | FLBewerbungObjectionData
    | FLKontaktLinkData
    | FLReportData
    | FLReportNoticeData
    | FLPictureRemovedData;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  secret: string | null;
  to: string;
  token: string | null;
}

/**
 * When the calling drain began: a mail handed back since then waits for the next drain, so each drain tries a mail once.
 */
export interface FLOutboxHandoutPayload {
  began_at: string;
}

/**
 * The owed mails one claim holds, oldest first; `lease` is null exactly where it holds none.
 */
export interface FLOutboxHandoutResponse {
  /** @minimum 0 */
  abandoned: number;
  lease: string | null;
  mails: FLOutboxHandout[];
}

export type FLOutboxResultKind = (typeof FLOutboxResultKind)[keyof typeof FLOutboxResultKind];

export const FLOutboxResultKind = {
  sent: "sent",
  retry: "retry",
  abandon: "abandon",
  held: "held",
} as const;

export type FLOutboxResultOutcome = (typeof FLOutboxResultOutcome)[keyof typeof FLOutboxResultOutcome];

export const FLOutboxResultOutcome = {
  sent: "sent",
  held: "held",
  abandoned: "abandoned",
  repeated: "repeated",
  ignored: "ignored",
} as const;

/**
 * The outcome of one handed-out mail's send, reported as the send returns.
 */
export interface FLOutboxResultPayload {
  delivery_reason: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /** @minLength 1 */
  lease: string;
  result: FLOutboxResultKind;
}

/**
 * What one report settled.
 */
export interface FLOutboxResultResponse {
  outcome: FLOutboxResultOutcome;
}

export type FLOutboxRetentionDays = 30;

/**
 * One mail of the sign-in library, owed to the address it names.
 */
export interface FLOutboxSignInPayload {
  data: FLSignInCodeData | FLPasskeyData | FLAccountErasureData | FLDeletionNoticeData;
  secret: string | null;
  /**
   * @minLength 1
   * @maxLength 254
   */
  to: string;
  valid_until: string | null;
}

export type FLOverviewAnswerKind = (typeof FLOverviewAnswerKind)[keyof typeof FLOverviewAnswerKind];

export const FLOverviewAnswerKind = {
  spielbestaetigung_overdue: "spielbestaetigung_overdue",
  spielbestaetigung_due: "spielbestaetigung_due",
} as const;

export type FLOverviewBewerbungRowKind = (typeof FLOverviewBewerbungRowKind)[keyof typeof FLOverviewBewerbungRowKind];

export const FLOverviewBewerbungRowKind = {
  bewerbung: "bewerbung",
} as const;

/**
 * One undecided application to play the season taking them, by its school's name and how many of its seats have confirmed.
 */
export interface FLOverviewBewerbungRow {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  bewerbung_id: string;
  kind: FLOverviewBewerbungRowKind;
  name: string;
  seats_confirmed: number;
}

export type FLOverviewBracketFaultRowKind = (typeof FLOverviewBracketFaultRowKind)[keyof typeof FLOverviewBracketFaultRowKind];

export const FLOverviewBracketFaultRowKind = {
  bracket_fault: "bracket_fault",
} as const;

export type FLOverviewFaultPlatzReason = (typeof FLOverviewFaultPlatzReason)[keyof typeof FLOverviewFaultPlatzReason];

export const FLOverviewFaultPlatzReason = {
  gruppe_too_small: "gruppe_too_small",
  tie_unresolved: "tie_unresolved",
} as const;

/**
 * A placing a slot waits on that its group cannot hand it: the group holds too few clubs, or no rule breaks a tie.
 */
export interface FLOverviewFaultPlatz {
  gruppe: FLGruppenNames;
  /** @exclusiveMinimum 0 */
  platz: number;
  reason: FLOverviewFaultPlatzReason;
}

export type FLOverviewFaultWiringReason = (typeof FLOverviewFaultWiringReason)[keyof typeof FLOverviewFaultWiringReason];

export const FLOverviewFaultWiringReason = {
  wiring: "wiring",
} as const;

/**
 * Wiring of the bracket the season cannot hold, whatever its shape.
 */
export interface FLOverviewFaultWiring {
  reason: FLOverviewFaultWiringReason;
}

export type FLOverviewFaultDepartedReason = (typeof FLOverviewFaultDepartedReason)[keyof typeof FLOverviewFaultDepartedReason];

export const FLOverviewFaultDepartedReason = {
  departed_occupant: "departed_occupant",
} as const;

/**
 * A club fielded on or after the day it left the season, by its name, the way it left and that day.
 */
export interface FLOverviewFaultDeparted {
  austritt_type: FLAustrittType;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  exited_since: string;
  reason: FLOverviewFaultDepartedReason;
  /** @minLength 1 */
  team_name: string;
}

export type FLOverviewFaultFieldedTwiceReason = (typeof FLOverviewFaultFieldedTwiceReason)[keyof typeof FLOverviewFaultFieldedTwiceReason];

export const FLOverviewFaultFieldedTwiceReason = {
  fielded_twice: "fielded_twice",
} as const;

/**
 * A club standing on another fixture of the same Spieltag too, by its name.
 */
export interface FLOverviewFaultFieldedTwice {
  reason: FLOverviewFaultFieldedTwiceReason;
  /** @minLength 1 */
  team_name: string;
}

export type FLOverviewFaultBookingReason = (typeof FLOverviewFaultBookingReason)[keyof typeof FLOverviewFaultBookingReason];

export const FLOverviewFaultBookingReason = {
  double_booked: "double_booked",
  retired_booking: "retired_booking",
} as const;

/**
 * A venue or a referee the fixture books that has retired, or that another fixture holds at the same hour.
 */
export interface FLOverviewFaultBooking {
  booking: FLBookingResource;
  reason: FLOverviewFaultBookingReason;
}

export type FLOverviewFault =
  FLOverviewFaultPlatz | FLOverviewFaultWiring | FLOverviewFaultDeparted | FLOverviewFaultFieldedTwice | FLOverviewFaultBooking;

/**
 * The referee as the admin reads serve them: the whole name and the payment.
 */
export interface FLSpielSchiedsrichterField {
  name: string | null;
  /** @minimum 0 */
  payment: number;
  schiedsrichter_id: string | null;
}

/**
 * The venue as the admin reads serve it, the rent included.
 */
export interface FLSpielortField {
  /** @minLength 1 */
  maps_query: string;
  /** @minimum 0 */
  mietpreis: number;
  /** @minLength 1 */
  name: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spielort_id: string;
}

/**
 * The same fixture for the admin reads: the referee as booked, whole name and payment, and the venue's rent.
 *
 * `version` counts the fixture's writes; a save sending it back is refused once another write has raised it.
 */
export interface FLSpielJoinedAdmin {
  ansetzung_confirmed: boolean | null;
  date: string | null;
  elfmeterschiessen: FLSpielElfmeterschiessen | null;
  ergebnis: string | null;
  for_third_place: boolean;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /**
   * @minLength 4
   * @maxLength 4
   */
  saison_id: string;
  saison_phase: FLSaisonPhase;
  schiedsrichter: FLSpielSchiedsrichterField | null;
  sonderereignis: FLSonderereignis | null;
  /** @exclusiveMinimum 0 */
  spiel_nr: number;
  spielort: FLSpielortField | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieltag_id: string;
  team1: FLSpielTeamFieldJoined | null;
  team1_quelle: FLSpielQuelle | null;
  team2: FLSpielTeamFieldJoined | null;
  team2_quelle: FLSpielQuelle | null;
  time: string | null;
  version: number;
}

/**
 * One derived fault of the season's bracket or bookings, on the fixture it names.
 */
export interface FLOverviewBracketFaultRow {
  fault: FLOverviewFault;
  kind: FLOverviewBracketFaultRowKind;
  spiel: FLSpielJoinedAdmin;
}

export type FLOverviewCardName = (typeof FLOverviewCardName)[keyof typeof FLOverviewCardName];

export const FLOverviewCardName = {
  due: "due",
  ergebnisse: "ergebnisse",
  teams: "teams",
  dates: "dates",
  bewerbungen: "bewerbungen",
} as const;

export type FLOverviewSpielRowKind = (typeof FLOverviewSpielRowKind)[keyof typeof FLOverviewSpielRowKind];

export const FLOverviewSpielRowKind = {
  appointment_missing: "appointment_missing",
  aufstellung_missing: "aufstellung_missing",
  ergebnis_missing: "ergebnis_missing",
  schiedsrichter_missing: "schiedsrichter_missing",
  spielort_missing: "spielort_missing",
  team_missing: "team_missing",
} as const;

/**
 * A fixture lacking what its kind names.
 */
export interface FLOverviewSpielRow {
  kind: FLOverviewSpielRowKind;
  spiel: FLSpielJoinedAdmin;
}

export type FLOverviewSpielbestaetigungRowKind = (typeof FLOverviewSpielbestaetigungRowKind)[keyof typeof FLOverviewSpielbestaetigungRowKind];

export const FLOverviewSpielbestaetigungRowKind = {
  spielbestaetigung_due: "spielbestaetigung_due",
  spielbestaetigung_overdue: "spielbestaetigung_overdue",
} as const;

export interface FLSpielbestaetigungPartyTeam {
  kind: "team";
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
}

export interface FLSpielbestaetigungPartySchiedsrichter {
  kind: "schiedsrichter";
  /** @pattern ^[0-9a-fA-F]{24}$ */
  schiedsrichter_id: string;
}

/**
 * One party's open confirmation row, a club's or the booked referee's: the row „Zusage eintragen“ records its agreement on.
 *
 * `name` is the one its own record holds.
 */
export interface FLOverviewParty {
  asked_at: string | null;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  due_by: string;
  lapsed_on: string | null;
  /** @minLength 1 */
  name: string;
  party: FLSpielbestaetigungPartyTeam | FLSpielbestaetigungPartySchiedsrichter;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spielbestaetigung_id: string;
}

/**
 * A fixture whose parties owe their answer: overdue where one party's answer has lapsed, else still due.
 */
export interface FLOverviewSpielbestaetigungRow {
  kind: FLOverviewSpielbestaetigungRowKind;
  parties: FLOverviewParty[];
  spiel: FLSpielJoinedAdmin;
}

export type FLOverviewVorschlagRowKind = (typeof FLOverviewVorschlagRowKind)[keyof typeof FLOverviewVorschlagRowKind];

export const FLOverviewVorschlagRowKind = {
  vorschlag_open: "vorschlag_open",
} as const;

/**
 * A date and time without a ground: a team's proposal, and the slot a row asked about, one a moved fixture left among them.
 */
export interface FLSpielbestaetigungAppointment {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  date: string;
  /** @pattern ^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$ */
  time: string;
}

/**
 * A club's decline proposing another date and hour, neither adopted nor discarded; its row is the one both acts write.
 */
export interface FLOverviewVorschlagRow {
  kind: FLOverviewVorschlagRowKind;
  reason: string | null;
  spiel: FLSpielJoinedAdmin;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spielbestaetigung_id: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  vorschlag: FLSpielbestaetigungAppointment;
}

export type FLOverviewSpielberichtRowKind = (typeof FLOverviewSpielberichtRowKind)[keyof typeof FLOverviewSpielberichtRowKind];

export const FLOverviewSpielberichtRowKind = {
  spielbericht_open: "spielbericht_open",
} as const;

export type FLSpielberichtOpenState = (typeof FLSpielberichtOpenState)[keyof typeof FLSpielberichtOpenState];

export const FLSpielberichtOpenState = {
  proposed: "proposed",
  differing: "differing",
  sides_changed: "sides_changed",
} as const;

/**
 * A report awaiting the administrator: not yet adopted or set aside, changed since, or written for other clubs.
 */
export interface FLOverviewSpielberichtRow {
  kind: FLOverviewSpielberichtRowKind;
  spiel: FLSpielJoinedAdmin;
  state: FLSpielberichtOpenState;
}

export type FLOverviewSpielplanRowKind = (typeof FLOverviewSpielplanRowKind)[keyof typeof FLOverviewSpielplanRowKind];

export const FLOverviewSpielplanRowKind = {
  spielplan_missing: "spielplan_missing",
} as const;

/**
 * A season holding no fixture, its Spielplan not yet drawn.
 */
export interface FLOverviewSpielplanRow {
  kind: FLOverviewSpielplanRowKind;
}

export type FLOverviewGruppeRowKind = (typeof FLOverviewGruppeRowKind)[keyof typeof FLOverviewGruppeRowKind];

export const FLOverviewGruppeRowKind = {
  gruppe_short: "gruppe_short",
} as const;

/**
 * A group of a season not yet drawn holding fewer clubs than its rules seat, which holds up the draw.
 */
export interface FLOverviewGruppeRow {
  gruppe: FLGruppenNames;
  kind: FLOverviewGruppeRowKind;
}

export type FLOverviewKontaktRowKind = (typeof FLOverviewKontaktRowKind)[keyof typeof FLOverviewKontaktRowKind];

export const FLOverviewKontaktRowKind = {
  kontakt_missing: "kontakt_missing",
} as const;

/**
 * A club still in the season holding no confirmed signatory, so that nobody there can agree to a match or admit a pupil.
 */
export interface FLOverviewKontaktRow {
  kind: FLOverviewKontaktRowKind;
  /** @minLength 1 */
  name: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
}

export type FLOverviewKaderRowKind = (typeof FLOverviewKaderRowKind)[keyof typeof FLOverviewKaderRowKind];

export const FLOverviewKaderRowKind = {
  kader_waiting: "kader_waiting",
} as const;

/**
 * A club still in the season whose squad holds a live row the league has not released, listed once the registration window has ended.
 */
export interface FLOverviewKaderRow {
  kind: FLOverviewKaderRowKind;
  /** @minLength 1 */
  name: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
}

export type FLOverviewRow =
  | FLOverviewSpielRow
  | FLOverviewSpielbestaetigungRow
  | FLOverviewVorschlagRow
  | FLOverviewSpielberichtRow
  | FLOverviewBracketFaultRow
  | FLOverviewSpielplanRow
  | FLOverviewGruppeRow
  | FLOverviewKontaktRow
  | FLOverviewKaderRow
  | FLOverviewBewerbungRow;

/**
 * One card and its rows, a fixture once, ordered by kind, then each fixture's day, undated last, then its number.
 *
 * On `dates` the fixtures follow every other row and stand by day before kind.
 */
export interface FLOverviewCard {
  card: FLOverviewCardName;
  rows: FLOverviewRow[];
}

export type FLOverviewGapKind = (typeof FLOverviewGapKind)[keyof typeof FLOverviewGapKind];

export const FLOverviewGapKind = {
  aufstellung_missing: "aufstellung_missing",
  ergebnis_missing: "ergebnis_missing",
  appointment_missing: "appointment_missing",
  spielort_missing: "spielort_missing",
  schiedsrichter_missing: "schiedsrichter_missing",
  team_missing: "team_missing",
} as const;

/**
 * One season as a frame's season button lists it: its id, its span and its status.
 */
export interface FLSaisonFrameEntry {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  end_date: string;
  id: string;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  start_date: string;
  status: FLSaisonStatus;
}

/**
 * The seasons a signed-in person holds a row in, the newest first, which their own frame's season button offers.
 */
export interface FLOwnSaisonsResponse {
  saisons: FLSaisonFrameEntry[];
}

export type FLOwnerWaitDays = 7;

export type FLPassFetchTimeoutMs = 65000;

/**
 * A seat holder's edit of a squad row.
 */
export interface FLPatchKaderRowPayload {
  nummer: string | null;
  position: FLSpielerPosition | null;
  rolle: FLSpielerRolle | null;
  stufe: FLSpielerStufe | null;
  /** @minimum 0 */
  version: number;
}

/**
 * The application window as a season write sends it, judged apart from the season's own span: it may open before the season does.
 */
export interface FLSaisonBewerbungPayload {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  end: string;
  open: boolean;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  start: string;
}

/**
 * When a pupil's entry is an ordinary one: from the season's activation to `end`, which falls before the season's start.
 *
 * Past `end` the link runs on until the season ends and an entry is a Nachnominierung; `open` pauses the link alone.
 */
export interface FLSaisonRegistrierung {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  end: string;
  open: boolean;
}

export type FLTiebreakOrder = (typeof FLTiebreakOrder)[keyof typeof FLTiebreakOrder];

export const FLTiebreakOrder = {
  tordifferenz: "tordifferenz",
  direkter_vergleich: "direkter_vergleich",
} as const;

export interface FLSaisonRules {
  /** @minItems 1 */
  allowed_stufen: FLSpielerStufe[];
  forfeit_ergebnis: FLSaisonForfeitErgebnis;
  /**
   * @maximum 50
   * @exclusiveMinimum 0
   */
  max_kader_size: number;
  /**
   * @maximum 16
   * @exclusiveMinimum 0
   */
  number_of_gruppen: number;
  points: FLSaisonPoints;
  /** @exclusiveMinimum 0 */
  qualifiers_per_gruppe: number;
  /**
   * @minimum 2
   * @maximum 8
   */
  teams_per_gruppe: number;
  tiebreak_order: FLTiebreakOrder;
}

export interface FLPatchSaisonPayload {
  bewerbung: FLSaisonBewerbungPayload | null;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  end_date: string;
  registrierung: FLSaisonRegistrierung | null;
  rules: FLSaisonRules;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  start_date: string;
  /** @minimum 0 */
  version: number;
}

export interface FLPatchSchiedsrichterPayload {
  default_payment: number | null;
  first_name: string | null;
  kontakt: FLKontaktPayload;
  last_name: string | null;
  schein_expires_on: string | null;
  team_id: string | null;
  /** @minimum 0 */
  version: number;
}

/**
 * The confirmation link a write owed the referee, which the Postausgang mints and mails: never the link itself.
 */
export interface FLSchiedsrichterMint {
  /** @minLength 1 */
  email: string;
}

export interface FLPatchSchiedsrichterResponse {
  confirmation: FLSchiedsrichterMint | null;
  /** @minimum 0 */
  version: number;
}

/**
 * A shoot-out as a save sends it: a key beside the two counts is refused, never dropped.
 */
export interface FLSpielElfmeterschiessenPayload {
  /** @minimum 0 */
  team1: number;
  /** @minimum 0 */
  team2: number;
}

/**
 * The referee as the save sends it: who, and what this fixture pays them.
 */
export interface FLSpielSchiedsrichterFieldPayload {
  /** @minimum 0 */
  payment: number;
  schiedsrichter_id: string | null;
}

/**
 * The venue as the save sends it: which ground, and what this fixture pays for it.
 */
export interface FLSpielortFieldPayload {
  /** @minimum 0 */
  mietpreis: number;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spielort_id: string;
}

/**
 * One side of a fixture as the save sends it: the team and its goals.
 *
 * A name sent is ignored: a side's name and shorthand are its season row's, joined at read.
 */
export interface FLSpielTeamFieldPayload {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  tore: number | null;
}

/**
 * A later fixture's stored result that a save deletes: its ground score, its shoot-out and a forfeit, each null where it held none.
 */
export interface FLSpielVoidedErgebnis {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spiel_id: string;
  /** @exclusiveMinimum 0 */
  spiel_nr: number;
  voided_elfmeterschiessen: FLSpielElfmeterschiessen | null;
  voided_ergebnis: string | null;
  voided_sonderereignis: FLSonderereignis | null;
}

export interface FLPatchSpielDataPayload {
  date: string | null;
  elfmeterschiessen: FLSpielElfmeterschiessenPayload | null;
  schiedsrichter: FLSpielSchiedsrichterFieldPayload | null;
  sonderereignis: FLSonderereignis | null;
  spielort: FLSpielortFieldPayload | null;
  team1: FLSpielTeamFieldPayload | null;
  team1_quelle: FLSpielQuelle | null;
  team2: FLSpielTeamFieldPayload | null;
  team2_quelle: FLSpielQuelle | null;
  time: string | null;
  /** @minimum 0 */
  version: number;
  voided_ergebnisse?: FLSpielVoidedErgebnis[];
}

/**
 * The numbers of every fixture the save moved beyond its own edit, the results it destroyed, and the fixture's `version` after it.
 *
 * `advanced_to` numbers the fixtures the bracket resolution rewrote and `released_sides` those that gave up a side for
 * this Spieltag; `voided_ergebnisse` is the set a save names back to delete those results.
 */
export interface FLPatchSpielDataResponse {
  /** @items.exclusiveMinimum 0 */
  advanced_to: number[];
  /** @items.exclusiveMinimum 0 */
  released_sides: number[];
  version: number;
  voided_ergebnisse: FLSpielVoidedErgebnis[];
}

/**
 * The Spieler editor's one save: the person, and their squad row in the season the page stands under.
 *
 * Replaced wholesale, with no consent and no address, each being the person's own to change.
 */
export interface FLPatchSpielerSaisonPayload {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  birth_date: string;
  /**
   * @minLength 1
   * @maxLength 80
   * @pattern ^\s*\p{L}[\p{L}\p{M}\-\u2010\u2011\u2013'\u2019\u2018\u02bc\u00b4`.\s]*$
   */
  first_name: string;
  last_name: string | null;
  nummer: string | null;
  position: FLSpielerPosition | null;
  rolle: FLSpielerRolle | null;
  stufe: FLSpielerStufe | null;
  /** @minimum 0 */
  version: number;
}

export interface FLPatchSpielortPayload {
  address: FLAddressPayload;
  /** @minimum 0 */
  default_mietpreis: number;
  /**
   * @minLength 1
   * @maxLength 120
   */
  name: string;
  /** @minimum 0 */
  version: number;
}

export interface FLPatchSpieltagPayload {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  end: string;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  start: string;
  /** @minimum 0 */
  version: number;
}

/**
 * The team editor's one save: the club, and its colour and group in the season the page stands under.
 *
 * Replaced wholesale, with no seat and no `austritt`: a seat is its own write's, and an exit is a write of its own,
 * which owes mail.
 */
export interface FLPatchTeamSaisonPayload {
  address: FLAddressPayload;
  /** @maxLength 4096 */
  description: string;
  /**
   * @minLength 1
   * @maxLength 120
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  full_name: string;
  gruppe: FLGruppenNames | null;
  /**
   * @minLength 1
   * @maxLength 60
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  name: string;
  schulform: FLSchulform | null;
  /** @pattern ^\s*[A-Za-z]{3}\s*$ */
  shorthand: string;
  trikot_farbe: FLTrikotFarbe | null;
  /** @minimum 0 */
  version: number;
  website_url: string | null;
}

export type FLPersonWindowDays = 30;

/**
 * The match a picture was taken at, each side's name null while no club is set.
 */
export interface FLPictureOfSpiel {
  kind: "spiel";
  saison_id: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spiel_id: string;
  spiel_nr: number;
  team1: string | null;
  team2: string | null;
}

/**
 * The pupil an own photo shows.
 */
export interface FLPictureOfSpieler {
  first_name: string;
  kind: "spieler";
  last_name: string | null;
  saison_id: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieler_id: string;
}

/**
 * The club a logo belongs to.
 */
export interface FLPictureOfTeam {
  kind: "team";
  name: string;
  saison_id: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
}

/**
 * One visitor's open report of a picture, its address null where none was given or its person was erased.
 */
export interface FLPictureReport {
  email: string | null;
  note: string | null;
  reason: FLReportReason;
  received_at: string;
}

export interface FLPostBanListEntryPayload {
  /**
   * @minLength 1
   * @maxLength 500
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  ban_reason: string;
  /**
   * @minLength 1
   * @maxLength 254
   */
  email: string;
  notify: boolean;
}

/**
 * The clubs whose confirmed contact seat the address holds in a running or planned season.
 */
export interface FLPostBanListEntryResponse {
  teams: string[];
}

/**
 * One school's application, as the public form submits it.
 *
 * `status`, `submitted_at` and `decision` are the server's.
 */
export interface FLPostBewerbungPayload {
  kader: FLBewerbungKaderPayload;
  kontakte: FLBewerbungKontaktePayload;
  /**
   * @minLength 4
   * @maxLength 4
   */
  saison_id: string;
  schule: FLBewerbungSchulePayload | null;
  /**
   * @minimum 1
   * @maximum 999
   */
  stufengroesse: number;
  team_id: string | null;
  trikot: FLBewerbungTrikotPayload;
  wunschgegner: string | null;
}

/**
 * A club's entry of its own referee: the address alone, the club being the seat's own and the fee the league's to set.
 */
export interface FLPostClubSchiedsrichterPayload {
  /**
   * @minLength 1
   * @maxLength 254
   */
  email: string;
}

/**
 * One pupil registering through a team's link.
 *
 * The team, the season, the state, the deadline and the confirmation link come from the invite and the clock, never from this body.
 */
export interface FLPostRegistrierungPayload {
  /**
   * @minLength 1
   * @maxLength 254
   */
  email: string;
  /**
   * @minLength 1
   * @maxLength 80
   * @pattern ^\s*\p{L}[\p{L}\p{M}\-\u2010\u2011\u2013'\u2019\u2018\u02bc\u00b4`.\s]*$
   */
  first_name: string;
  /**
   * @minLength 1
   * @maxLength 80
   * @pattern ^\s*\p{L}[\p{L}\p{M}\-\u2010\u2011\u2013'\u2019\u2018\u02bc\u00b4`.\s]*$
   */
  last_name: string;
  nummer: string | null;
  position: FLSpielerPosition | null;
  stufe: FLSpielerStufe | null;
  /**
   * @minLength 1
   * @maxLength 128
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  token: string;
}

export interface FLPostSaisonPayload {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  end_date: string;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  start_date: string;
}

/**
 * The league's entry: the address the referee confirms at, who gives the rest of their details themselves.
 */
export interface FLPostSchiedsrichterPayload {
  default_payment: number | null;
  /**
   * @minLength 1
   * @maxLength 254
   */
  email: string;
  team_id: string | null;
}

/**
 * The link an entry owed the referee, the league's or a club's, which every entry owes.
 */
export interface FLPostSchiedsrichterResponse {
  confirmation: FLSchiedsrichterMint;
}

export interface FLPostSpielortPayload {
  address: FLAddressPayload;
  /** @minimum 0 */
  default_mietpreis: number;
  /**
   * @minLength 1
   * @maxLength 120
   */
  name: string;
}

/**
 * The venue a create stored, which its caller may book at once.
 */
export interface FLPostSpielortResponse {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
}

/**
 * One club's entry into a season.
 */
export interface FLPostTeamEntryPayload {
  gruppe: FLGruppenNames;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  trikot_farbe: FLTrikotFarbe | null;
}

export interface FLPostTeamPayload {
  address: FLAddressPayload;
  /** @maxLength 4096 */
  description: string;
  /**
   * @minLength 1
   * @maxLength 120
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  full_name: string;
  /**
   * @minLength 1
   * @maxLength 60
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  name: string;
  schulform: FLSchulform | null;
  /** @pattern ^\s*[A-Za-z]{3}\s*$ */
  shorthand: string;
  website_url: string | null;
}

/**
 * The sign-in addresses a pass of the account sweep asks about.
 */
export interface FLReferencesPayload {
  /**
   * @minItems 1
   * @maxItems 250
   */
  identifiers: string[];
}

/**
 * Which of them nothing references, and nothing of the records that reference the others.
 */
export interface FLReferencesResponse {
  unreferenced: string[];
}

/**
 * The team's answer to the question the read asked: the person this registration is admitted into, or none.
 */
export interface FLRegistrierungAdmitPayload {
  spieler_id: string | null;
}

/**
 * One pupil's own answer: their date of birth and the two consents.
 */
export interface FLRegistrierungConfirmationPayload {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  birth_date: string;
  media: boolean;
  scope: FLEinwilligungScope;
  text_versions: FLSpielerTextVersions;
  /**
   * @minLength 1
   * @maxLength 128
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  token: string;
}

/**
 * A link opened again after the pupil's own answer.
 */
export interface FLRegistrierungConfirmationViewConfirmed {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  answered_at: string;
  state: "confirmed";
}

/**
 * A standing link: what the pupil registered for, what a yes publishes, until when, and the age bounds their answer is judged by.
 */
export interface FLRegistrierungConfirmationViewValid {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  /** @exclusiveMinimum 0 */
  maximum_age: number;
  minimum_age: number;
  nummer: string | null;
  position: FLSpielerPosition | null;
  /** @minLength 1 */
  published_name: string;
  returning: boolean;
  saison_id: string;
  /** @minLength 1 */
  schule: string;
  state: "valid";
  /** @minLength 1 */
  team: string;
}

/**
 * Why the team declines, from a closed set or not at all.
 */
export interface FLRegistrierungDeclinePayload {
  reason: FLRegistrierungDecisionReason | null;
}

export type FLRegistrierungMinAgeYears = 16;

/**
 * Why the administration removes a picture, which the photo's person or the club's contact people are told.
 */
export interface FLRemovePicturePayload {
  reason: FLReportReason;
}

/**
 * A complete application of the season whose school takes the place, accepted by the replacement.
 */
export interface FLReplacementBewerbung {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  shorthand?: string | null;
  trikot_farbe: FLTrikotFarbe | null;
  /** @minimum 0 */
  version: number;
}

/**
 * Which club takes this season's row over, or which application's school does, one of the two. The path names the club going out.
 */
export interface FLReplaceSaisonTeamPayload {
  bewerbung?: FLReplacementBewerbung | null;
  incoming_team_id?: string | null;
}

/**
 * One reported picture as the list shows it.
 */
export interface FLReportRow {
  belongs_to: FLPictureOfSpieler | FLPictureOfTeam | FLPictureOfSpiel;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  photo_id: string;
  reason: FLReportReason;
}

/**
 * Every reported picture, the longest waiting first.
 */
export interface FLReportListResponse {
  reports: FLReportRow[];
}

/**
 * A visitor's report of one picture, with the address its answers go to where they gave one.
 */
export interface FLReportPayload {
  email: string | null;
  note: string | null;
  reason: FLReportReason;
}

/**
 * What a ban is judged on: the address of the photo's pupil, and how many photos of theirs the administration removed in 12 months.
 */
export interface FLReportedPerson {
  email: string;
  removed_count: number;
}

/**
 * One reported picture with everything its decision reads.
 */
export interface FLReportResponse {
  belongs_to: FLPictureOfSpieler | FLPictureOfTeam | FLPictureOfSpiel;
  person: FLReportedPerson | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  photo_id: string;
  reason: FLReportReason;
  reports: FLPictureReport[];
}

/**
 * Why each of the editor's season acts would be refused if pressed now, judged by its write's own rules; null where it takes it.
 *
 * `activate` and `undraw` are their writes' whole judgement, and `create` the draw's judgement of the stored rules
 * over the clubs entered.
 */
export interface FLSaisonActRefusals {
  activate: Code | null;
  create: Code | null;
  undraw: Code | null;
}

/**
 * When the league accepts applications for this season: while today lies between `start` and `end`, both included.
 *
 * `open` pauses the form alone, its dates untouched and the applications already received staying in triage.
 */
export interface FLSaisonBewerbung {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  end: string;
  open: boolean;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  start: string;
}

/**
 * The season as its editor reads it, with whether it has started, whether a fixture of it has taken place and whether it is decided.
 */
export interface FLSaisonAdmin {
  begun: boolean;
  bewerbung: FLSaisonBewerbung | null;
  decided: boolean;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  end_date: string;
  /** @pattern ^[0-9]{4}$ */
  id: string;
  registrierung: FLSaisonRegistrierung | null;
  rules: FLSaisonRules;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  start_date: string;
  status: FLSaisonStatus;
  taken_place: boolean;
  version: number;
}

/**
 * A complete application of the season a replacement may accept into the place it hands over.
 */
export interface FLSaisonAdminIncomingBewerbung {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  name: string;
  shorthand: string | null;
  version: number;
  wunschfarbe: FLTrikotFarbe;
}

/**
 * A club a replacement may bring into the season: one still in the league that holds no row of it and no open application of it names.
 */
export interface FLSaisonAdminIncomingTeam {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  name: string;
  shorthand: string;
}

/**
 * One season as the admin list shows it: whether it has started and is decided, and how many clubs and matches it holds.
 */
export interface FLSaisonAdminListed {
  begun: boolean;
  bewerbung: FLSaisonBewerbung | null;
  /** @minimum 0 */
  count_spiele: number;
  /** @minimum 0 */
  count_teams: number;
  decided: boolean;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  end_date: string;
  /** @pattern ^[0-9]{4}$ */
  id: string;
  registrierung: FLSaisonRegistrierung | null;
  rules: FLSaisonRules;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  start_date: string;
  status: FLSaisonStatus;
  version: number;
}

/**
 * The three rules a season's fixture list is a function of, as one combination the season's other rules admit.
 */
export interface FLSpielplanShape {
  /**
   * @maximum 16
   * @exclusiveMinimum 0
   */
  number_of_gruppen: number;
  /** @exclusiveMinimum 0 */
  qualifiers_per_gruppe: number;
  /**
   * @minimum 2
   * @maximum 8
   */
  teams_per_gruppe: number;
}

/**
 * A season's Spielplan as every write judges it: the matchdays and fixtures it holds, counted per read, and the draw's day.
 */
export interface FLSaisonDrawn {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  generated_at: string;
  /** @minimum 0 */
  spiele: number;
  /** @minimum 0 */
  spieltage: number;
}

/**
 * One club's row of the season as the season editor lists it.
 */
export interface FLSaisonAdminTeam {
  austritt: FLAustritt | null;
  gruppe: FLGruppenNames;
  name: string;
  shorthand: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  trikot_farbe: FLTrikotFarbe | null;
}

/**
 * What the season editor shows, in one read: its season, clubs, shapes and matchdays, its acts' states and its registration links.
 *
 * `shapes` is every shape the season's other rules admit, which its rules form offers;
 * `spielplan` is the Spielplan the season holds, `null` while it holds no fixture; `invitations`
 * holds one row per club, in `teams`' order.
 */
export interface FLSaisonAdminResponse {
  incoming_bewerbungen: FLSaisonAdminIncomingBewerbung[];
  incoming_teams: FLSaisonAdminIncomingTeam[];
  invitations: FLInvitationLinkRow[];
  refusals: FLSaisonActRefusals;
  saison: FLSaisonAdmin;
  shapes: FLSpielplanShape[];
  spielplan: FLSaisonDrawn | null;
  teams: FLSaisonAdminTeam[];
}

/**
 * Every season, a planned one included, the newest first, and the one the site is on.
 *
 * `active_saison_id` is null for a league no season has been activated in; a season stays active, finished or not,
 * until the next is activated.
 */
export interface FLSaisonFrameResponse {
  active_saison_id: string | null;
  saisons: FLSaisonFrameEntry[];
}

export interface FLSaisonOverviewResponse {
  bewerbungen_saison_id: string;
  cards: FLOverviewCard[];
}

/**
 * A retention pass over the seasons: how many of its writes failed, each met again by the next pass.
 */
export interface FLSaisonRetentionResponse {
  failed: number;
}

/**
 * The season's application window and where it stands today.
 *
 * `start` is a promise on `upcoming` alone: a paused window and one past its end both read `closed`.
 */
export interface FLStagesBewerbung {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  end: string;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  start: string;
  state: FLBewerbungWindowState;
}

export type FLStageNowStage = (typeof FLStageNowStage)[keyof typeof FLStageNowStage];

export const FLStageNowStage = {
  bewerbung: "bewerbung",
  teams: "teams",
  registrierung: "registrierung",
  spieltag: "spieltag",
} as const;

/**
 * The stage the season stands at, `spieltag` being the matchday whose `state` is `now`, and whether it runs today.
 *
 * `running` is true only while the day lies inside the stage's own dates, and never on a paused window.
 */
export interface FLStageNow {
  running: boolean;
  stage: FLStageNowStage;
}

export type FLStagesSpieltagState = (typeof FLStagesSpieltagState)[keyof typeof FLStagesSpieltagState];

export const FLStagesSpieltagState = {
  done: "done",
  now: "now",
  coming: "coming",
} as const;

/**
 * One matchday as a stage, with none of its matches: `done` once nothing of it is left to play.
 */
export interface FLStagesSpieltag {
  end: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /** @minimum 1 */
  position: number;
  saison_phase: FLSaisonPhase;
  start: string | null;
  state: FLStagesSpieltagState;
}

/**
 * One season as its stages, with no match but its opening one, and until its activation with none of its draw.
 *
 * `opening_spiel` is the one the landing serves, null while no group match is dated and until the activation, as
 * `drawn_on` and every matchday are; `now` is null once nothing is left to play, and `podium` until the season is
 * decided.
 */
export interface FLSaisonStagesResponse {
  bewerbung: FLStagesBewerbung | null;
  drawn_on: string | null;
  now: FLStageNow | null;
  opening_spiel: FLLandingOpeningSpiel | null;
  podium: [FLLandingSide | null, FLLandingSide | null, FLLandingSide | null, FLLandingSide | null] | null;
  registrierung_ends_on: string | null;
  spieltage: FLStagesSpieltag[];
  starts_at: string;
}

/**
 * One seat's link as the contacts editor reads it: the stored link and whether it has lapsed.
 */
export interface FLSaisonTeamConfirmationView {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  declined_at: string | null;
  delivery: FLOutboxStatus | null;
  expired: boolean;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  sent_at: string;
}

export interface FLSaisonTeamConfirmationsView {
  ansprechperson: FLSaisonTeamConfirmationView | null;
  stellvertretung: FLSaisonTeamConfirmationView | null;
  trainer: FLSaisonTeamConfirmationView | null;
}

/**
 * A season's clubs, by name.
 */
export interface FLSaisonTeamsResponse {
  teams: FLSaisonTeamEntry[];
}

/**
 * Why the list's act would be refused if pressed now, by its write's own judgement; null where it takes it.
 */
export interface FLSaisonsAdminRefusals {
  create: Code | null;
}

/**
 * Every season, with the id the next create mints and why a create would be refused now.
 */
export interface FLSaisonsAdminListResponse {
  /**
   * @minLength 4
   * @maxLength 4
   */
  next_saison_id: string;
  refusals: FLSaisonsAdminRefusals;
  saisons: FLSaisonAdminListed[];
}

export type FLScheinState = (typeof FLScheinState)[keyof typeof FLScheinState];

export const FLScheinState = {
  valid: "valid",
  missing: "missing",
} as const;

/**
 * A referee's two wordings: the name and the media switch.
 */
export interface FLSchiedsrichterTextVersions {
  media: FLMediaTextVersion;
  scope: FLNameTextVersion;
}

/**
 * A referee's own two choices on their record.
 */
export interface FLSchiedsrichterAccountEinwilligungPayload {
  evidence_state: FLEinwilligungStatePayload;
  media: boolean;
  scope: FLEinwilligungScope;
  text_versions: FLSchiedsrichterTextVersions;
}

/**
 * What a referee answered through their link, as the administration reads it: the day and the two choices, never the evidence.
 */
export interface FLSchiedsrichterAnswer {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  confirmed_at: string;
  media: boolean;
  scope: FLEinwilligungScope;
}

/**
 * A referee's channel as the administration reads it.
 */
export interface FLSchiedsrichterKontakt {
  email: string;
  phone: string | null;
}

/**
 * One referee as their editor reads them: the list's row, the fields the save writes, and the link's days.
 *
 * No birthdate: it is asked once for the age check, and no page of the administration shows it.
 */
export interface FLSchiedsrichterAdmin {
  confirmation: FLConfirmation;
  default_payment: number | null;
  einwilligung: FLSchiedsrichterAnswer | null;
  first_name: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  inactive_since: string | null;
  kontakt: FLSchiedsrichterKontakt;
  last_name: string | null;
  /** @minLength 1 */
  name: string;
  schein_expires_on: string | null;
  schein_seen_at: string | null;
  schein_seen_by: string | null;
  schein_state: FLScheinState;
  state: FLConfirmationState;
  team_id: string | null;
  version: number;
}

/**
 * One referee as the administration's list shows them: the name, where the entry stands, and how to reach them.
 */
export interface FLSchiedsrichterAdminRow {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  inactive_since: string | null;
  kontakt: FLSchiedsrichterKontakt;
  /** @minLength 1 */
  name: string;
  schein_state: FLScheinState;
  state: FLConfirmationState;
}

export interface FLSchiedsrichterConfirmationPayload {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  birth_date: string;
  /**
   * @minLength 1
   * @maxLength 80
   * @pattern ^\s*\p{L}[\p{L}\p{M}\-\u2010\u2011\u2013'\u2019\u2018\u02bc\u00b4`.\s]*$
   */
  first_name: string;
  /**
   * @minLength 1
   * @maxLength 80
   * @pattern ^\s*\p{L}[\p{L}\p{M}\-\u2010\u2011\u2013'\u2019\u2018\u02bc\u00b4`.\s]*$
   */
  last_name: string;
  media: boolean;
  /** @pattern ^([+]?[ 0-9\-()./]{2,19}[0-9])$ */
  phone: string;
  scope: FLEinwilligungScope;
  text_versions: FLSchiedsrichterTextVersions;
  /**
   * @minLength 1
   * @maxLength 128
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  token: string;
}

/**
 * A link opened again after its consent.
 */
export interface FLSchiedsrichterConfirmationViewConfirmed {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  answered_at: string;
  state: "confirmed";
}

/**
 * A standing link: the question's day and the age bounds its answer is judged by.
 */
export interface FLSchiedsrichterConfirmationViewValid {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  /** @exclusiveMinimum 0 */
  maximum_age: number;
  minimum_age: number;
  state: "valid";
  team: string | null;
}

/**
 * A club a picker offers: the entry's, one still in the league holding no row of the season; a referee's, every live one and their own.
 */
export interface FLTeamEntryTeam {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  name: string;
}

export interface FLSchiedsrichterListResponse {
  schiedsrichter: FLSchiedsrichterAdminRow[];
  teams: FLTeamEntryTeam[];
}

export type FLSchiedsrichterMinAgeYears = 16;

export interface FLSchiedsrichterReactivateResponse {
  confirmation: FLSchiedsrichterMint | null;
}

export interface FLSchiedsrichterSingleResponse {
  bookings: FLSpielJoinedAdmin[];
  delivery: FLOutboxStatus | null;
  schiedsrichter: FLSchiedsrichterAdmin;
  teams: FLTeamEntryTeam[];
}

export type FLSpielbestaetigungSchiedsrichterState =
  (typeof FLSpielbestaetigungSchiedsrichterState)[keyof typeof FLSpielbestaetigungSchiedsrichterState];

export const FLSpielbestaetigungSchiedsrichterState = {
  valid: "valid",
  agreed: "agreed",
  declined: "declined",
  expired: "expired",
  invalid: "invalid",
  cancelled: "cancelled",
} as const;

/**
 * One fixture booked to the signed-in referee, as their one list shows it.
 *
 * The fixture as the public reads serve it, with its matchday, the booking they were asked about and the report they owe.
 */
export interface FLSchiedsrichterSpiel {
  ansetzung_confirmed: boolean | null;
  bericht_owed: boolean;
  /** @minimum 1 */
  count_spieltage_in_phase: number;
  date: string | null;
  elfmeterschiessen: FLSpielElfmeterschiessen | null;
  ergebnis: string | null;
  for_third_place: boolean;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  officiates: boolean;
  past: boolean;
  reportable: boolean;
  /**
   * @minLength 4
   * @maxLength 4
   */
  saison_id: string;
  saison_phase: FLSaisonPhase;
  schiedsrichter: FLSpielSchiedsrichterFieldPublic | null;
  sonderereignis: FLSonderereignis | null;
  /** @exclusiveMinimum 0 */
  spiel_nr: number;
  spielbestaetigung_id: string | null;
  spielort: FLSpielortFieldPublic | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieltag_id: string;
  /** @minimum 1 */
  spieltag_position: number;
  state: FLSpielbestaetigungSchiedsrichterState | null;
  submitted_at: string | null;
  team1: FLSpielTeamFieldJoined | null;
  team1_quelle: FLSpielQuelle | null;
  team2: FLSpielTeamFieldJoined | null;
  team2_quelle: FLSpielQuelle | null;
  time: string | null;
  version: number;
}

/**
 * A referee's fixtures of one season, in the order the draw numbered them.
 */
export interface FLSchiedsrichterSpieleResponse {
  saison_id: string;
  spiele: FLSchiedsrichterSpiel[];
}

/**
 * One pass of the unconfirmed entries' clock: the entries it erased and the ones it passed over, which stay due.
 */
export interface FLSchiedsrichterSweepResponse {
  erased: number;
  failed: number;
}

/**
 * A seat holder's own two choices for every seat they hold on one row.
 *
 * Both choices on every press: a page that sent one alone would leave the other judged by nothing.
 */
export interface FLSeatEinwilligungPayload {
  evidence_state: FLEinwilligungStatePayload;
  media: boolean;
  scope: FLKontaktKenntnisnahmeScope;
  text_versions: FLSeatTextVersions;
}

/**
 * The sign-in gate's whole answer: the records' two flags, the ban and the grant, and no record itself.
 *
 * The ban narrows neither flag: whether a barred person signs in is the gate's to decide.
 */
export interface FLSignInResponse {
  account: boolean;
  admin_tier: FLAdminTier | null;
  barred: boolean;
  unconfirmed: boolean;
}

/**
 * Each side's line-up marks, whatever the season's status.
 *
 * Null for an open side, and on both sides of a fixture that owes no line-up: one with no day or hour, one decided or
 * called off, or one fielding a club out by its day.
 */
export interface FLSpielEditorAufstellungMarks {
  team1: FLAufstellungMarks | null;
  team2: FLAufstellungMarks | null;
}

/**
 * Each side's line-up as the editor's line states it, the club the fixture fields there now; null where it has stored none.
 */
export interface FLSpielEditorAufstellungen {
  team1: FLAufstellungSummary | null;
  team2: FLAufstellungSummary | null;
}

/**
 * One card: who was shown it, when, and its colour.
 *
 * A null `spieler_id` names nobody, as a goal's does; a side whose club holds no squad still takes cards.
 */
export interface FLSpielberichtCard {
  colour: FLCardColour;
  /** @pattern ^[0-9]{1,3}(\+[0-9]{1,2})?$ */
  minute: string;
  side: FLSpielSide;
  spieler_id: string | null;
}

export type FLSpielberichtSonderereignis = (typeof FLSpielberichtSonderereignis)[keyof typeof FLSpielberichtSonderereignis];

export const FLSpielberichtSonderereignis = {
  abgebrochen: "abgebrochen",
  nichtantreten_team1: "nichtantreten_team1",
  nichtantreten_team2: "nichtantreten_team2",
} as const;

/**
 * The referee's proposed result, which only the administrator's own save applies.
 *
 * Each count is the entries credited to that side, written by the report's save and sent by no form, and both are null
 * on a no-show alone, whose goals the save composes from the season's forfeit.
 */
export interface FLSpielberichtVorschlag {
  elfmeterschiessen: FLSpielElfmeterschiessen | null;
  sonderereignis: FLSpielberichtSonderereignis | null;
  team1_tore: number | null;
  team2_tore: number | null;
}

/**
 * A pupil a goal or a card names, by the names their record holds, both null where no record holds the pupil.
 */
export interface FLSpielEditorSpieler {
  first_name: string | null;
  last_name: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieler_id: string;
}

/**
 * One goal; a null `spieler_id` names nobody, a scorer the referee did not recognise or one erased since.
 */
export interface FLSpielberichtScorer {
  eigentor: boolean;
  /** @pattern ^[0-9]{1,3}(\+[0-9]{1,2})?$ */
  minute: string;
  side: FLSpielSide;
  spieler_id: string | null;
}

export type FLSpielberichtState = (typeof FLSpielberichtState)[keyof typeof FLSpielberichtState];

export const FLSpielberichtState = {
  proposed: "proposed",
  adopted: "adopted",
  differing: "differing",
  set_aside: "set_aside",
  cancelled: "cancelled",
  awarded: "awarded",
  sides_changed: "sides_changed",
} as const;

/**
 * The fixture's report as the editor's Spielbericht section shows it: its goals, cards and remarks, and the result they propose.
 *
 * `version` is the report document's, which a save adopting the report or setting it aside sends back.
 */
export interface FLSpielEditorBericht {
  cards: FLSpielberichtCard[];
  ergebnis_vorschlag: FLSpielberichtVorschlag;
  named: FLSpielEditorSpieler[];
  remarks: string | null;
  scorers: FLSpielberichtScorer[];
  sides_changed: FLSpielSide[];
  state: FLSpielberichtState;
  version: number;
}

export type FLSpielEditorBookingRefusedReason = (typeof FLSpielEditorBookingRefusedReason)[keyof typeof FLSpielEditorBookingRefusedReason];

export const FLSpielEditorBookingRefusedReason = {
  retired: "retired",
  unconfirmed: "unconfirmed",
  without_schein: "without_schein",
  own_team: "own_team",
} as const;

/**
 * Why the save refuses to book a referee onto the fixture as it stands.
 */
export interface FLSpielEditorBookingRefused {
  reason: FLSpielEditorBookingRefusedReason;
}

/**
 * A referee whose licence ends before the fixture's day, which the save refuses to book onto it.
 */
export interface FLSpielEditorBookingScheinExpires {
  reason: "schein_expires";
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  schein_expires_on: string;
}

/**
 * A referee the editor offers: their whole name, the fee they default to, and why the save refuses to book them here.
 */
export interface FLSpielEditorSchiedsrichter {
  default_payment: number | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /** @minLength 1 */
  name: string;
  refusal: FLSpielEditorBookingRefused | FLSpielEditorBookingScheinExpires | null;
}

/**
 * A venue the editor offers: its name, the rent it defaults to, and the day it retired, null while it serves.
 */
export interface FLSpielEditorSpielort {
  /** @minimum 0 */
  default_mietpreis: number;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  inactive_since: string | null;
  /** @minLength 1 */
  name: string;
}

/**
 * A club a knockout fixture's Begegnung offers for either side, by the name and shorthand its season row holds.
 */
export interface FLSpielEditorTeam {
  fieldable: boolean;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /** @minLength 1 */
  name: string;
  on_spieltag: boolean;
  /** @minLength 1 */
  shorthand: string;
}

/**
 * One of the match's people without the media consent, whom no picture may show, a pupil by what a picture shows: club and shirt.
 */
export interface FLSpielEditorWithoutEinwilligung {
  name: string;
  nummer: string | null;
  side: FLSpielSide | null;
}

/**
 * One pupil an entry names, as the base tier serves them, without their record's id.
 *
 * The names where the pupil's consent publishes them, the surname as an initial; both null where it does not, and
 * where the entry names nobody, which the two cases share.
 */
export interface FLSpielberichtSpielerPublic {
  first_name: string | null;
  last_name: string | null;
}

/**
 * One card, `side` its player's club.
 */
export interface FLSpielberichtCardPublic {
  colour: FLCardColour;
  /** @pattern ^[0-9]{1,3}(\+[0-9]{1,2})?$ */
  minute: string;
  side: FLSpielSide;
  spieler: FLSpielberichtSpielerPublic;
}

/**
 * One goal: `side` is the scorer's own club, and an own goal (`eigentor`) counts for the other one.
 */
export interface FLSpielberichtScorerPublic {
  eigentor: boolean;
  /** @pattern ^[0-9]{1,3}(\+[0-9]{1,2})?$ */
  minute: string;
  side: FLSpielSide;
  spieler: FLSpielberichtSpielerPublic;
}

/**
 * What the public may read of one match's report.
 *
 * The scorers and the cards only while the referee's report reads `adopted` -- adopted, unchanged since, and
 * matching the result -- each by minute; null otherwise, which is "not official yet" where an empty list is "nobody
 * scored".
 */
export interface FLSpielberichtPublic {
  cards: FLSpielberichtCardPublic[] | null;
  scorers: FLSpielberichtScorerPublic[] | null;
}

/**
 * Where one side of a group match stands in the Tabelle: its group, and its `platz`, null while it holds none.
 */
export interface FLSpielSideStanding {
  gruppe: FLGruppenNames;
  platz: number | null;
}

/**
 * Each side's place in the Tabelle on a group match.
 *
 * Null on a knockout match, whose round is the match's own phase, and for a side the groups do not list.
 */
export interface FLSpielSideStandings {
  team1: FLSpielSideStanding | null;
  team2: FLSpielSideStanding | null;
}

/**
 * One match as its page and its pop-up show it.
 *
 * The match, its matchday's `position` and its phase's count of matchdays, which together name the matchday, where
 * each side stands, each side's line-up, what the public may read of its report, null where none is stored, and its
 * pictures' ids in upload order.
 */
export interface FLSpielPageResponse {
  aufstellungen: FLAufstellungenPublic;
  bericht: FLSpielberichtPublic | null;
  /** @minimum 1 */
  count_spieltage_in_phase: number;
  /** @items.pattern ^[0-9a-fA-F]{24}$ */
  photo_ids: string[];
  spiel: FLSpielJoined;
  /** @minimum 1 */
  spieltag_position: number;
  standings: FLSpielSideStandings;
}

/**
 * The clubs the fixture fielded at the block's last write, null on a slot then open.
 *
 * Stamped by every write and on no payload: entries go by side, and a knockout correction can re-field one.
 */
export interface FLSpielberichtSides {
  team1: string | null;
  team2: string | null;
}

/**
 * The referee's account of one match and its one proposal; the referee's every correction clears its adoption.
 */
export interface FLSpielberichtBericht {
  adopted: boolean;
  cards: FLSpielberichtCard[];
  ergebnis_vorschlag: FLSpielberichtVorschlag;
  remarks: string | null;
  scorers: FLSpielberichtScorer[];
  sides: FLSpielberichtSides;
  submitted_at: string;
}

/**
 * One card as the referee's save sends it: a key the card does not declare is refused, never dropped.
 */
export interface FLSpielberichtCardPayload {
  colour: FLCardColour;
  /** @pattern ^[0-9]{1,3}(\+[0-9]{1,2})?$ */
  minute: string;
  side: FLSpielSide;
  spieler_id: string | null;
}

/**
 * What the referee proposes beside the goals: a shoot-out, or the event the match ended in.
 */
export interface FLSpielberichtVorschlagPayload {
  elfmeterschiessen: FLSpielElfmeterschiessenPayload | null;
  sonderereignis: FLSpielberichtSonderereignis | null;
}

/**
 * One goal as the referee's save sends it: a key the goal does not declare is refused, never dropped.
 */
export interface FLSpielberichtScorerPayload {
  eigentor: boolean;
  /** @pattern ^[0-9]{1,3}(\+[0-9]{1,2})?$ */
  minute: string;
  side: FLSpielSide;
  spieler_id: string | null;
}

export interface FLSpielberichtBerichtPayload {
  /** @maxItems 60 */
  cards: FLSpielberichtCardPayload[];
  ergebnis_vorschlag: FLSpielberichtVorschlagPayload;
  remarks: string | null;
  /** @maxItems 60 */
  scorers: FLSpielberichtScorerPayload[];
}

/**
 * A pupil a report may name or names, with the names their record holds, both null where no record holds the pupil.
 */
export interface FLSpielberichtSpieler {
  first_name: string | null;
  last_name: string | null;
  nummer: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieler_id: string;
}

/**
 * Each side's live squad of the season, the pupils a new entry may name.
 */
export interface FLSpielberichtKader {
  team1: FLSpielberichtSpieler[];
  team2: FLSpielberichtSpieler[];
}

/**
 * The whole `bericht` block, written wholesale by the referee's PUT.
 */
export interface FLSpielberichtPayload {
  bericht: FLSpielberichtBerichtPayload;
  version: number | null;
}

/**
 * The fixture a report is about, as its form states it: no money, no booking, no result.
 */
export interface FLSpielberichtSpiel {
  date: string | null;
  saison_id: string;
  saison_phase: FLSaisonPhase;
  sonderereignis: FLSonderereignis | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spiel_id: string;
  spielort: FLSpielortFieldPublic | null;
  team1: FLSpielberichtTeam | null;
  team2: FLSpielberichtTeam | null;
  time: string | null;
}

/**
 * The booked referee's form, the stored remarks included.
 */
export interface FLSpielberichtSchiedsrichterResponse {
  bericht: FLSpielberichtBericht | null;
  completed: boolean;
  elfmeterschiessen_in_gruppenphase: boolean;
  kader: FLSpielberichtKader;
  named: FLSpielberichtSpieler[];
  reportable: boolean;
  sides_changed: FLSpielSide[];
  spiel: FLSpielberichtSpiel;
  version: number | null;
}

export type FLSpielbestaetigungByKontaktKind = (typeof FLSpielbestaetigungByKontaktKind)[keyof typeof FLSpielbestaetigungByKontaktKind];

export const FLSpielbestaetigungByKontaktKind = {
  kontakt: "kontakt",
} as const;

/**
 * The seat its holder answered from, never the person: of two seats one person holds, the first that signs for the team is recorded.
 */
export interface FLSpielbestaetigungByKontakt {
  kind: FLSpielbestaetigungByKontaktKind;
  seat: FLKontaktSeat;
}

export type FLSpielbestaetigungByAdminKind = (typeof FLSpielbestaetigungByAdminKind)[keyof typeof FLSpielbestaetigungByAdminKind];

export const FLSpielbestaetigungByAdminKind = {
  admin: "admin",
} as const;

/**
 * An administrator's act, naming nobody: the record keeps how a thing was settled, not who typed it.
 */
export interface FLSpielbestaetigungByAdmin {
  kind: FLSpielbestaetigungByAdminKind;
}

export type FLSpielbestaetigungBySchiedsrichterKind =
  (typeof FLSpielbestaetigungBySchiedsrichterKind)[keyof typeof FLSpielbestaetigungBySchiedsrichterKind];

export const FLSpielbestaetigungBySchiedsrichterKind = {
  schiedsrichter: "schiedsrichter",
} as const;

export interface FLSpielbestaetigungBySchiedsrichter {
  kind: FLSpielbestaetigungBySchiedsrichterKind;
}

export type FLSpielbestaetigungBy = FLSpielbestaetigungByKontakt | FLSpielbestaetigungByAdmin | FLSpielbestaetigungBySchiedsrichter;

export type FLSpielbestaetigungAnswerKind = (typeof FLSpielbestaetigungAnswerKind)[keyof typeof FLSpielbestaetigungAnswerKind];

export const FLSpielbestaetigungAnswerKind = {
  agreed: "agreed",
  declined: "declined",
} as const;

/**
 * Written once, while the row is open: a second press finds the row answered and changes nothing.
 */
export interface FLSpielbestaetigungAnswer {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  at: string;
  by: FLSpielbestaetigungBy;
  kind: FLSpielbestaetigungAnswerKind;
  reason: string | null;
  vorschlag: FLSpielbestaetigungAppointment | null;
}

export type FLSpielbestaetigungState = (typeof FLSpielbestaetigungState)[keyof typeof FLSpielbestaetigungState];

export const FLSpielbestaetigungState = {
  valid: "valid",
  vorschlag: "vorschlag",
  agreed: "agreed",
  declined: "declined",
  expired: "expired",
  invalid: "invalid",
  cancelled: "cancelled",
} as const;

/**
 * A Spielbestätigung row as the match editor reads it, the state it stands in, a closed row's included, and the league's acts it takes.
 *
 * Never `vorschlag`: an open row reads `valid` while its party may still answer.
 */
export interface FLSpielbestaetigungEditorRow {
  ansetzung: FLSpielbestaetigungAppointment;
  answer: FLSpielbestaetigungAnswer | null;
  asked_at: string | null;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  due_by: string;
  enterable: boolean;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  lapsed_on: string | null;
  party: FLSpielbestaetigungPartyTeam | FLSpielbestaetigungPartySchiedsrichter;
  state: FLSpielbestaetigungState;
  vorschlag_open: FLSpielbestaetigungAppointment | null;
}

/**
 * The administrator's Zusage for a party that answered elsewhere, and how it was given.
 *
 * No way to choose: the one press records a Zusage, and a decline without a proposal would sit in no queue.
 */
export interface FLSpielbestaetigungEnterPayload {
  /**
   * @minLength 1
   * @maxLength 500
   * @pattern ^[^\x00\v\f\u0085\u2028\u2029]*$
   */
  reason: string;
}

/**
 * A referee's answer about one row naming them: a decline gives a reason, which the administrator reads.
 */
export interface FLSpielbestaetigungSchiedsrichterAnswerPayload {
  answer: FLSpielbestaetigungAnswerKind;
  reason: string | null;
}

/**
 * A pass over the running seasons, counted: what it closed, the rows it asked or reminded, and the mails it owed the Postausgang.
 */
export interface FLSpielbestaetigungSweepResponse {
  asked: number;
  closed: number;
  failed: number;
  mails: number;
  reminded: number;
}

export interface FLSpielbestaetigungVorschlagPayload {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  date: string;
  /** @pattern ^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$ */
  time: string;
}

/**
 * One club's answer about one Ansetzung, from whichever of its two signatory seats presses first.
 */
export interface FLSpielbestaetigungTeamAnswerPayload {
  answer: FLSpielbestaetigungAnswerKind;
  reason: string | null;
  vorschlag: FLSpielbestaetigungVorschlagPayload | null;
}

export type FLSpielbestaetigungTeamState = (typeof FLSpielbestaetigungTeamState)[keyof typeof FLSpielbestaetigungTeamState];

export const FLSpielbestaetigungTeamState = {
  valid: "valid",
  vorschlag: "vorschlag",
  expired: "expired",
  agreed: "agreed",
  declined: "declined",
} as const;

/**
 * The clubs, the day, the hour and the ground a page or a message states, the fixture's as it stands.
 */
export interface FLSpielbestaetigungViewAnsetzung {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  date: string;
  spielort: FLSpielortFieldPublic | null;
  team1_name: string;
  team2_name: string;
  /** @pattern ^([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]$ */
  time: string;
}

/**
 * One fixture for the match editor, money and `version` included, and all its sections offer and show beside it.
 */
export interface FLSpieleAdminSingleResponse {
  aufstellung_marks: FLSpielEditorAufstellungMarks;
  aufstellungen: FLSpielEditorAufstellungen;
  elfmeterschiessen_in_gruppenphase: boolean;
  /** @items.pattern ^[0-9a-fA-F]{24}$ */
  photo_ids: string[];
  request_on: string | null;
  saison_begun: boolean;
  saison_status: FLSaisonStatus;
  schiedsrichter: FLSpielEditorSchiedsrichter[];
  spiel: FLSpielJoinedAdmin;
  spielbericht: FLSpielEditorBericht | null;
  spielbestaetigungen: FLSpielbestaetigungEditorRow[];
  spielorte: FLSpielEditorSpielort[];
  spieltag_end: string | null;
  spieltag_start: string | null;
  stand_in_enterable: boolean;
  teams: FLSpielEditorTeam[] | null;
  without_einwilligung: FLSpielEditorWithoutEinwilligung[];
}

/**
 * One matchday as the administrator's Spiele list shows it, its matches in the admin shape.
 */
export interface FLSpielplanSpieltagAdmin {
  byes: string[];
  end: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /** @minimum 1 */
  position: number;
  /**
   * @minLength 4
   * @maxLength 4
   */
  saison_id: string;
  saison_phase: FLSaisonPhase;
  spiele: FLSpielJoinedAdmin[];
  start: string | null;
  version: number;
}

/**
 * A season's matchdays and knockout rounds in playing order, matches in the admin shape, and the one to open on.
 *
 * `current_spieltag_id` is the first matchday holding a match still to be played, else the last, and the last in a
 * finished season; null for a season with no matchday.
 */
export interface FLSpieleSpielplanAdminResponse {
  current_spieltag_id: string | null;
  spieltage: FLSpielplanSpieltagAdmin[];
}

/**
 * One squad row as the Spieler list shows it: the person's name and nothing else of them.
 */
export interface FLSpielerAdminRow {
  /** @minLength 1 */
  first_name: string;
  inactive_since: string | null;
  is_nachnominiert: boolean;
  last_name: string | null;
  nummer: string | null;
  nummer_double: boolean;
  released_on: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieler_id: string;
  stufe: FLSpielerStufe | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  team_name: string | null;
}

/**
 * One season's squad rows, every team's, live and ausgetragen alike, sorted by name.
 */
export interface FLSpielerAdminListResponse {
  spieler: FLSpielerAdminRow[];
}

/**
 * What a pupil answered, as the administration reads it: the day and the two choices, never the evidence.
 */
export interface FLSpielerAnswer {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  confirmed_at: string;
  media: boolean;
  scope: FLEinwilligungScope;
}

/**
 * One squad row as an anonymous visitor may read it: the surname an initial, and no `stufe` or consent record.
 */
export interface FLSpielerPublic {
  first_name: string | null;
  last_name: string | null;
  nummer: string | null;
  photo_id: string | null;
  position: FLSpielerPosition | null;
  rolle: FLSpielerRolle | null;
}

/**
 * The squad row the editor stands on, with the name its club plays the season under.
 */
export interface FLSpielerSaisonKader {
  inactive_since: string | null;
  is_nachnominiert: boolean;
  nummer: string | null;
  nummer_double: boolean;
  position: FLSpielerPosition | null;
  released_on: string | null;
  rolle: FLSpielerRolle | null;
  stufe: FLSpielerStufe | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  team_name: string | null;
}

/**
 * The person as the editor shows them: their own record, which outlives the season.
 */
export interface FLSpielerSaisonPerson {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  birth_date: string;
  einwilligung: FLSpielerAnswer;
  email: string;
  /** @minLength 1 */
  first_name: string;
  last_name: string | null;
}

/**
 * What the Spieler editor shows in one read: the person, their row of the season, and what its boxes may offer.
 */
export interface FLSpielerSaisonAdminResponse {
  /** @minItems 1 */
  allowed_stufen: FLSpielerStufe[];
  kader: FLSpielerSaisonKader;
  person: FLSpielerSaisonPerson;
  photo_id: string | null;
  saison_status: FLSaisonStatus;
  taken_rollen: FLSpielerRolle[];
  /** @minimum 0 */
  version: number;
}

/**
 * One squad row as its own pupil reads it, with the name the club played that season under.
 */
export interface FLSpielerSelfKaderRow {
  inactive_since: string | null;
  is_nachnominiert: boolean;
  nummer: string | null;
  position: FLSpielerPosition | null;
  released_on: string | null;
  rolle: FLSpielerRolle | null;
  saison_id: string;
  stufe: FLSpielerStufe | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  team_name: string;
  /** @minimum 0 */
  tore: number;
}

/**
 * One of the pupil's matches, with their own place in the line-up that names them or their club's.
 */
export interface FLSpielerSaisonSelfSpiel {
  ansetzung_confirmed: boolean | null;
  /** @minimum 1 */
  count_spieltage_in_phase: number;
  date: string | null;
  elfmeterschiessen: FLSpielElfmeterschiessen | null;
  ergebnis: string | null;
  for_third_place: boolean;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /**
   * @minLength 4
   * @maxLength 4
   */
  saison_id: string;
  saison_phase: FLSaisonPhase;
  schiedsrichter: FLSpielSchiedsrichterFieldPublic | null;
  sonderereignis: FLSonderereignis | null;
  /** @exclusiveMinimum 0 */
  spiel_nr: number;
  spielort: FLSpielortFieldPublic | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieltag_id: string;
  /** @minimum 1 */
  spieltag_position: number;
  starts: boolean | null;
  team1: FLSpielTeamFieldJoined | null;
  team1_quelle: FLSpielQuelle | null;
  team2: FLSpielTeamFieldJoined | null;
  team2_quelle: FLSpielQuelle | null;
  time: string | null;
  version: number;
}

/**
 * A pupil's own season: where they play, their goals, and their matches.
 */
export interface FLSpielerSaisonSelfResponse {
  kader: FLSpielerSelfKaderRow | null;
  saison_id: string;
  spiele: FLSpielerSaisonSelfSpiel[];
}

export interface FLSpielort {
  address: FLAddress;
  /** @minimum 0 */
  default_mietpreis: number;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  inactive_since: string | null;
  /** @minLength 1 */
  maps_query: string;
  /** @minLength 1 */
  name: string;
  version: number;
}

export interface FLSpielorteListResponse {
  spielorte: FLSpielort[];
}

export interface FLSpielorteSingleResponse {
  spiele: FLSpielJoinedAdmin[];
  spielort: FLSpielort;
}

/**
 * A season's matchdays in the order they are played, and the one the Spielplan opens on.
 *
 * `current_spieltag_id` is null for a season with no matchday.
 */
export interface FLSpielplanResponse {
  current_spieltag_id: string | null;
  spieltage: FLSpielplanSpieltag[];
}

/**
 * A matchday as its editor reads it, with how many matchdays its phase holds, by which a page names a round's legs.
 */
export interface FLSpieltagAdmin {
  /** @minimum 1 */
  count_spieltage_in_phase: number;
  end: string | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /** @minimum 1 */
  position: number;
  /**
   * @minLength 4
   * @maxLength 4
   */
  saison_id: string;
  saison_phase: FLSaisonPhase;
  start: string | null;
  version: number;
}

/**
 * One matchday and its season's `status`, which says whether the matchday can still be re-dated.
 */
export interface FLSpieltagAdminResponse {
  saison_status: FLSaisonStatus;
  spieltag: FLSpieltagAdmin;
}

/**
 * One referee record the mailbox names, by its id alone.
 */
export interface FLSubjectSchiedsrichter {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  schiedsrichter_id: string;
}

/**
 * One contact seat the mailbox holds on a season's junction row.
 *
 * Per seat and never per person: one row seats one person twice where `trainer_is_also` says so.
 */
export interface FLSubjectSeat {
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  saison_end_date: string;
  saison_id: string;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  saison_start_date: string;
  saison_status: FLSaisonStatus;
  seat: FLKontaktSeat;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  team_name: string;
  team_shorthand: string;
}

/**
 * One pupil record the mailbox names, by its id alone.
 */
export interface FLSubjectSpieler {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieler_id: string;
}

/**
 * Which confirmed, live records one mailbox matches, and the grant it holds.
 */
export interface FLSubjectResponse {
  admin_tier: FLAdminTier | null;
  granted_since: string | null;
  schiedsrichter: FLSubjectSchiedsrichter[];
  seats: FLSubjectSeat[];
  spieler: FLSubjectSpieler | null;
  unconfirmed: boolean;
}

/**
 * The two clubs a group swap exchanges, in either order.
 *
 * Neither side carries a `gruppe`: reading one from the payload would let a stale form write a
 * group nobody stands in.
 */
export interface FLSwapGruppenPayload {
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team1_id: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team2_id: string;
}

export interface FLTeamStatistik {
  /** @minimum 0 */
  count_cancelled_spiele: number;
  /** @minimum 0 */
  count_played_spiele: number;
  /** @minimum 0 */
  niederlagen: number;
  /** @minimum 0 */
  niederlagen_elfmeterschiessen: number;
  /** @minimum 0 */
  punkte: number;
  /** @minimum 0 */
  siege: number;
  /** @minimum 0 */
  siege_elfmeterschiessen: number;
  /** @minimum 0 */
  tore_conceded: number;
  /** @minimum 0 */
  tore_scored: number;
  /** @minimum 0 */
  unentschieden: number;
}

/**
 * One row of the Tabelle: the standing row and its placing, null for a club with no match or gone before its group was decided.
 */
export interface FLTabelleRow {
  austritt_type: FLAustrittType | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  logo_id: string | null;
  /** @minLength 1 */
  name: string;
  platz: number | null;
  /** @pattern ^[A-Z]{3}$ */
  shorthand: string;
  statistik: FLTeamStatistik;
}

export type FLTabelle = Partial<Record<FLGruppenNames, FLTabelleRow[]>>;

/**
 * One season's Tabelle: each group's standing over the group phase, how many of each group advance, and how it is scored.
 */
export interface FLTabelleResponse {
  gruppen: FLTabelle;
  points: FLSaisonPoints;
  /** @exclusiveMinimum 0 */
  qualifiers_per_gruppe: number;
  tiebreak_order: FLTiebreakOrder;
}

/**
 * One group a season offers, closed where it is full.
 */
export interface FLTeamGruppeOffer {
  full: boolean;
  gruppe: FLGruppenNames;
}

/**
 * What the list's entry dialog offers, and why the entry would be refused now.
 */
export interface FLTeamEntryOffer {
  closed: boolean;
  gruppen: FLTeamGruppeOffer[];
  taken: FLTrikotFarbe[];
  teams: FLTeamEntryTeam[];
}

/**
 * A team's registration link: the live link, whether it opens anything, and what the season's press would do for the team.
 */
export interface FLTeamLinkState {
  invitation: FLInvitation | null;
  paused: boolean;
  running: boolean;
  skipped: FLInvitationSkipReason | null;
}

export type FLTeamListState = (typeof FLTeamListState)[keyof typeof FLTeamListState];

export const FLTeamListState = {
  active: "active",
  departed: "departed",
  outside: "outside",
  retired: "retired",
} as const;

/**
 * One junction row as seen from its club: which season, which group, and the record if any.
 */
export interface FLTeamMembership {
  austritt: FLAustritt | null;
  confirmations: FLSaisonTeamConfirmationsView | null;
  gruppe: FLGruppenNames;
  kontakte: FLSaisonTeamKontakteAdmin | null;
  saison_id: string;
  trikot_farbe: FLTrikotFarbe | null;
  version: number;
}

/**
 * One coming fixture of the team holding a day and an hour, with its line-up's marks.
 */
export interface FLTeamPanelAufstellung {
  ansetzung: FLSpielbestaetigungViewAnsetzung;
  marks: FLAufstellungMarks;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spiel_id: string;
}

/**
 * One pending registration as the Übersicht names it: who waits, as what, and whether the team may admit them yet.
 */
export interface FLTeamPanelRegistrierung {
  admissible: boolean;
  /** @minLength 1 */
  first_name: string;
  /** @minLength 1 */
  last_name: string;
  position: FLSpielerPosition | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  registrierung_id: string;
  stufe: FLSpielerStufe | null;
}

/**
 * One live referee tied to the team, as its card lists them.
 */
export interface FLTeamPanelSchiedsrichter {
  deadline: string | null;
  /** @minLength 1 */
  name: string;
  schein_state: FLScheinState;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  schiedsrichter_id: string;
  state: FLConfirmationState;
}

/**
 * One person on the team's seats as the people beside them see it: who, which seats, and whether they answered their link.
 *
 * A Trainer holding a second seat is one entry naming both, and no address, telephone number or birthdate is served,
 * only administrators seeing those.
 */
export interface FLTeamSeat {
  confirmed: boolean;
  name: string | null;
  seats: FLKontaktSeat[];
}

/**
 * The team's half of the fixture's rent and of its referee's fee, the fee's null while no referee is booked.
 */
export interface FLTeamPanelKostenanteil {
  mietpreis: number;
  payment: number | null;
}

export type FLTeamPanelSpielbestaetigungState = (typeof FLTeamPanelSpielbestaetigungState)[keyof typeof FLTeamPanelSpielbestaetigungState];

export const FLTeamPanelSpielbestaetigungState = {
  valid: "valid",
  vorschlag: "vorschlag",
  expired: "expired",
  declined: "declined",
} as const;

/**
 * One date the league asked the team to confirm, while it still holds work for the team or waits on the league.
 *
 * An agreed date is no row here, and a declined one stays, with the team's own proposal, until the league adopts or
 * discards it.
 */
export interface FLTeamPanelSpielbestaetigung {
  ansetzung: FLSpielbestaetigungViewAnsetzung;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  deadline: string;
  kostenanteil: FLTeamPanelKostenanteil | null;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  saison_end: string;
  side: FLSpielSide;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spiel_id: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spielbestaetigung_id: string;
  spieltag_start: string | null;
  state: FLTeamPanelSpielbestaetigungState;
  vorschlag: FLSpielbestaetigungAppointment | null;
}

/**
 * A team's Übersicht in one read: the team's head, the work open for it, its three seats and its referees.
 *
 * The three lists of work are open work alone and carry no totals.
 */
export interface FLTeamOverviewResponse {
  aufstellungen: FLTeamPanelAufstellung[];
  /** @minLength 1 */
  full_name: string;
  logo_id: string | null;
  registrierung_ends_on: string | null;
  registrierungen: FLTeamPanelRegistrierung[];
  schiedsrichter: FLTeamPanelSchiedsrichter[];
  seats: FLTeamSeat[];
  /** @minLength 1 */
  shorthand: string;
  spielbestaetigungen: FLTeamPanelSpielbestaetigung[];
}

/**
 * One of a club's matches with its matchday's `position` and its phase's count of matchdays, which the page names the matchday by.
 */
export interface FLTeamPageSpiel {
  ansetzung_confirmed: boolean | null;
  /** @minimum 1 */
  count_spieltage_in_phase: number;
  date: string | null;
  elfmeterschiessen: FLSpielElfmeterschiessen | null;
  ergebnis: string | null;
  for_third_place: boolean;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /**
   * @minLength 4
   * @maxLength 4
   */
  saison_id: string;
  saison_phase: FLSaisonPhase;
  schiedsrichter: FLSpielSchiedsrichterFieldPublic | null;
  sonderereignis: FLSonderereignis | null;
  /** @exclusiveMinimum 0 */
  spiel_nr: number;
  spielort: FLSpielortFieldPublic | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieltag_id: string;
  /** @minimum 1 */
  spieltag_position: number;
  team1: FLSpielTeamFieldJoined | null;
  team1_quelle: FLSpielQuelle | null;
  team2: FLSpielTeamFieldJoined | null;
  team2_quelle: FLSpielQuelle | null;
  time: string | null;
  version: number;
}

/**
 * The club as its page in one season shows it: the school, its group, and how it left the season if it did.
 *
 * The whole `austritt` record, reason and day: this page is the one that publishes them.
 */
export interface FLTeamPageTeam {
  address: FLAddress;
  austritt: FLAustritt | null;
  /** @maxLength 4096 */
  description: string;
  /** @minLength 1 */
  full_name: string;
  gruppe: FLGruppenNames;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  logo_id: string | null;
  /** @minLength 1 */
  name: string;
  schulform: FLSchulform | null;
  /** @pattern ^[A-Z]{3}$ */
  shorthand: string;
  website_url: string | null;
}

/**
 * One club's page in one season: the club, its row of the Tabelle, its matches and its squad.
 *
 * `standing` is null for a club no group of the Tabelle lists, one that left the league; `spiele` are in the order the
 * draw numbered them, each with its matchday's `position`; the squad is the base tier's, names withheld where the
 * pupil's consent does not publish them.
 */
export interface FLTeamPageResponse {
  kader: FLSpielerPublic[];
  spiele: FLTeamPageSpiel[];
  standing: FLTabelleRow | null;
  team: FLTeamPageTeam;
}

/**
 * One of the team's matches as its own list shows it: the fixture and its matchday, and the two things that can be open on it.
 */
export interface FLTeamPanelSpiel {
  ansetzung_confirmed: boolean | null;
  aufstellung: FLAufstellungMarks | null;
  /** @minimum 1 */
  count_spieltage_in_phase: number;
  date: string | null;
  elfmeterschiessen: FLSpielElfmeterschiessen | null;
  ergebnis: string | null;
  for_third_place: boolean;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  /**
   * @minLength 4
   * @maxLength 4
   */
  saison_id: string;
  saison_phase: FLSaisonPhase;
  schiedsrichter: FLSpielSchiedsrichterFieldPublic | null;
  sonderereignis: FLSonderereignis | null;
  /** @exclusiveMinimum 0 */
  spiel_nr: number;
  spielbestaetigung: FLSpielbestaetigungTeamState | null;
  spielort: FLSpielortFieldPublic | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  spieltag_id: string;
  /** @minimum 1 */
  spieltag_position: number;
  team1: FLSpielTeamFieldJoined | null;
  team1_quelle: FLSpielQuelle | null;
  team2: FLSpielTeamFieldJoined | null;
  team2_quelle: FLSpielQuelle | null;
  time: string | null;
  version: number;
}

/**
 * The club document as it is stored.
 */
export interface FLTeamRecord {
  address: FLAddress;
  /** @maxLength 4096 */
  description: string;
  /** @minLength 1 */
  full_name: string;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  inactive_since: string | null;
  /** @minLength 1 */
  name: string;
  schulform: FLSchulform | null;
  /** @pattern ^[A-Z]{3}$ */
  shorthand: string;
  version: number;
  website_url: string | null;
}

/**
 * The season a team editor stands under, as far as the editor's locks read it.
 */
export interface FLTeamSaisonFacts {
  begun: boolean;
  id: string;
  registrierung_end: string | null;
  /** @pattern ^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$ */
  start_date: string;
  status: FLSaisonStatus;
}

/**
 * What the team editor shows in one read: the club, its row of the season, and what each of its acts would meet.
 */
export interface FLTeamSaisonAdminResponse {
  gruppe_locked: boolean;
  gruppen: FLTeamGruppeOffer[];
  kader_waiting: FLKaderWaitingRow[];
  link: FLTeamLinkState | null;
  logo_id: string | null;
  membership: FLTeamMembership | null;
  retire_blocked_by: string | null;
  saison: FLTeamSaisonFacts;
  taken_trikot_farben: FLTrikotFarbe[];
  team: FLTeamRecord;
  /** @minimum 0 */
  version: number;
}

export type FLTeamShorthandLength = 3;

/**
 * Every fixture of one team in one season, in the order the draw numbered them.
 */
export interface FLTeamSpieleResponse {
  saison_id: string;
  spiele: FLTeamPanelSpiel[];
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
}

/**
 * One club as the Teams list shows it: the name it plays this season under, or today's for a club holding no row of it.
 */
export interface FLTeamsAdminRow {
  austritt_type: FLAustrittType | null;
  gruppe: FLGruppenNames | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  id: string;
  inactive_since: string | null;
  name: string;
  shorthand: string;
  trikot_farbe: FLTrikotFarbe | null;
}

/**
 * One season's Teams list, and what its entry dialog offers.
 */
export interface FLTeamsAdminListResponse {
  entry: FLTeamEntryOffer;
  teams: FLTeamsAdminRow[];
}

/**
 * The token of the link a person opened, in the body: a token in a URL reaches the edge's access line.
 */
export interface FLTokenPayload {
  /**
   * @minLength 1
   * @maxLength 128
   * @pattern ^[^\x00\n\v\f\r\u0085\u2028\u2029]*$
   */
  token: string;
}

/**
 * One pupil's goals of a season, under the club their squad row of it names, the surname an initial.
 *
 * Both names, the number, the position and the photo are null where the pupil's consent withholds the name.
 */
export interface FLTorschuetze {
  first_name: string | null;
  last_name: string | null;
  nummer: string | null;
  photo_id: string | null;
  /** @minimum 1 */
  platz: number;
  position: FLSpielerPosition | null;
  /** @pattern ^[0-9a-fA-F]{24}$ */
  team_id: string;
  team_name: string;
  team_shorthand: string;
  /** @minimum 1 */
  tore: number;
}

/**
 * Every scorer of one season by goals, from adopted reports, without own goals and goals naming nobody.
 *
 * Pupils level on goals share a `platz`, the named ahead of the nameless.
 */
export interface FLTorschuetzenResponse {
  torschuetzen: FLTorschuetze[];
}

/**
 * The record's version after an editor's save, which the editor's next save sends.
 */
export interface FLVersionResponse {
  /** @minimum 0 */
  version: number;
}

export type FieldCode = (typeof FieldCode)[keyof typeof FieldCode];

export const FieldCode = {
  duplicate_key: "duplicate_key",
  kontakt_email_taken: "kontakt_email_taken",
  kontakt_phone_taken: "kontakt_phone_taken",
  bewerbung_kontakt_repeated: "bewerbung_kontakt_repeated",
  trikot_farbe_taken: "trikot_farbe_taken",
  team_name_taken: "team_name_taken",
  team_entry_bewerbung_open: "team_entry_bewerbung_open",
  kader_rolle_taken: "kader_rolle_taken",
  kader_nummer_outside_range: "kader_nummer_outside_range",
  spiel_double_booked: "spiel_double_booked",
  address_change_taken: "address_change_taken",
  address_barred: "address_barred",
  grant_barred: "grant_barred",
  admin_address: "admin_address",
  ban_list_admin: "ban_list_admin",
  grant_exists: "grant_exists",
  own_address: "own_address",
  address_change_unchanged: "address_change_unchanged",
  ansetzung_vorschlag_unchanged: "ansetzung_vorschlag_unchanged",
  booking_unknown_resource: "booking_unknown_resource",
  booking_unconfirmed_schiedsrichter: "booking_unconfirmed_schiedsrichter",
  booking_without_schein: "booking_without_schein",
  booking_schein_expires: "booking_schein_expires",
  booking_own_team: "booking_own_team",
  payload_refused: "payload_refused",
  bewerbung_submission_subject_unresolved: "bewerbung_submission_subject_unresolved",
  spieler_not_in_kader: "spieler_not_in_kader",
  spieler_not_released: "spieler_not_released",
  eligibility_disqualified: "eligibility_disqualified",
  state_forfeit_without_two_sides: "state_forfeit_without_two_sides",
  state_ergebnis_on_a_non_event: "state_ergebnis_on_a_non_event",
  rules_qualifiers_above_gruppe: "rules_qualifiers_above_gruppe",
  rules_points_out_of_order: "rules_points_out_of_order",
  rules_forfeit_sieger_not_ahead: "rules_forfeit_sieger_not_ahead",
  rules_gruppen_in_use: "rules_gruppen_in_use",
  rules_capacity_below_use: "rules_capacity_below_use",
  rules_kader_below_use: "rules_kader_below_use",
  saison_span_below_spielplan: "saison_span_below_spielplan",
  austritt_before_saison_start: "austritt_before_saison_start",
  ansetzung_vorschlag_past: "ansetzung_vorschlag_past",
  saison_start_austritt_stored: "saison_start_austritt_stored",
  registrierung_window_reaches_saison_start: "registrierung_window_reaches_saison_start",
  confirmation_age: "confirmation_age",
  spiel_outside_spieltag: "spiel_outside_spieltag",
  saison_span_below_spieltage: "saison_span_below_spieltage",
  saison_start_taken_place: "saison_start_taken_place",
  spieltag_outside_saison: "spieltag_outside_saison",
  spieltag_span_below_spiele: "spieltag_span_below_spiele",
  spieltag_start_out_of_order: "spieltag_start_out_of_order",
} as const;

export const ProbeResponseValue = {
  status: "ok",
} as const;
export type ProbeResponse = typeof ProbeResponseValue;

export type Rule = (typeof Rule)[keyof typeof Rule];

export const Rule = {
  acceptance_with_proposal: "acceptance_with_proposal",
  acceptance_with_reason: "acceptance_with_reason",
  bewerbung_window_ends_before_start: "bewerbung_window_ends_before_start",
  date_not_in_calendar: "date_not_in_calendar",
  decline_without_proposal: "decline_without_proposal",
  decline_without_reason: "decline_without_reason",
  elfmeterschiessen_without_draw: "elfmeterschiessen_without_draw",
  elfmeterschiessen_without_winner: "elfmeterschiessen_without_winner",
  email_not_accepted: "email_not_accepted",
  good_spieler_exceed_kader: "good_spieler_exceed_kader",
  nichtantreten_with_elfmeterschiessen: "nichtantreten_with_elfmeterschiessen",
  nichtantreten_with_scorers: "nichtantreten_with_scorers",
  saison_ends_before_start: "saison_ends_before_start",
  slot_against_formation: "slot_against_formation",
  slot_named_twice: "slot_named_twice",
  spieler_named_twice: "spieler_named_twice",
  spieltag_ends_before_start: "spieltag_ends_before_start",
  starters_exceed_eleven: "starters_exceed_eleven",
  text_version_of_another_wording: "text_version_of_another_wording",
  url_not_accepted: "url_not_accepted",
} as const;

/**
 * A refusal or a fault, its status naming which
 */
export type FailureResponse = FLFailureBody;

export type AccountPostAddressChangeParams = {
  /** Judge this write as it would be judged, and write nothing */
  dry_run?: boolean;
};

export type AddressChangePostAddressChangeAdminParams = {
  /** Judge this write as it would be judged, and write nothing */
  dry_run?: boolean;
};

export type BanListPostBanListEntryParams = {
  /** Judge this write as it would be judged, and write nothing */
  dry_run?: boolean;
};

export type BewerbungenGetBewerbungenAdminParams = {
  saison_id: string;
};

export type BewerbungenPostKontaktSeatParams = {
  /** Judge this write as it would be judged, and write nothing */
  dry_run?: boolean;
};

export type GrantsPostGrantParams = {
  /** Judge this write as it would be judged, and write nothing */
  dry_run?: boolean;
};

export type GrantsPostHandoverParams = {
  /** Judge this write as it would be judged, and write nothing */
  dry_run?: boolean;
};

export type IdentityPostWithdrawalParams = {
  /** Report what this entry would end, and write nothing */
  dry_run?: boolean;
};

export type PhotosGetPhotoParams = {
  /** The picture's small copy */
  preview?: boolean;
};

export type SchiedsrichterPostSchiedsrichterParams = {
  /** Judge this write as it would be judged, and write nothing */
  dry_run?: boolean;
};

export type SchiedsrichterPatchSchiedsrichterParams = {
  /** Judge this write as it would be judged, and write nothing */
  dry_run?: boolean;
};

export type SpieleGetSpieleSpielplanParams = {
  /** The season whose matchdays and knockout rounds the list shows */
  saison_id: string;
};

export type SpielePatchSpielParams = {
  /** The `version` of the fixture's Spielbericht the editor was seeded from, to stamp it adopted */
  adopts_bericht?: number | null;
  /** The `version` of the fixture's Spielbericht the editor showed, to set it aside where the result differs while it still stands at that version, so a correction sent since stays open */
  shows_bericht?: number | null;
  /** Report what this payload would move and destroy, and write nothing */
  dry_run?: boolean;
};

export type SpielerGetSpielerAdminParams = {
  saison_id: string;
};

export type TeamsGetTeamsAdminParams = {
  saison_id: string;
  gruppe?: FLGruppenNames | null;
  state?: FLTeamListState | null;
};

export type TeamsPutKontaktSeatParams = {
  /** Judge this write as it would be judged, and write nothing */
  dry_run?: boolean;
};
