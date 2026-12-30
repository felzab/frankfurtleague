"""The bounds more than one schema states, named once so no two slices drift apart, a derived one never re-spelled as a literal."""

from typing import Final, Literal

# The address ceilings, stated by the payload address alone so a stored value over one still reads.
ADDRESS_POSTCODE_LENGTH: Final = 5
ADDRESS_STREET_MAX_LENGTH: Final = 120
ADDRESS_CITY_MAX_LENGTH: Final = 80
# Its own constant rather than `city`'s, though the numbers agree: a district and a city are bounded
# for the same reason and by separate judgements, so raising one must not silently raise the other.
ADDRESS_DISTRICT_MAX_LENGTH: Final = 80

# Wide enough for a hyphenated range carrying a letter suffix, the longest thing the field's
# alphabet of digits, a hyphen and a/b/c can spell as a real address. Anything longer is not one.
ADDRESS_HOUSE_NUMBER_MAX_LENGTH: Final = 16

# RFC 5321's whole-address ceiling, which email-validator applies, published so the frontend's address rule refuses at
# the same length with the length's own German rather than the API's generic sentence.
type FLKontaktEmailMaxLength = Literal[254]
KONTAKT_EMAIL_MAX_LENGTH: Final[FLKontaktEmailMaxLength] = 254

# One floor for all three seats: the league checks who may sign a team's contract at the signing, never on a seat.
type FLBewerbungKontaktMinAgeYears = Literal[16]
BEWERBUNG_KONTAKT_MIN_AGE_YEARS: Final[FLBewerbungKontaktMinAgeYears] = 16

# Every birth date's ceiling, in each flow taking one: it refuses a mistyped century rather than a real age.
BIRTH_DATE_MAX_AGE_YEARS: Final = 120

# How long every link asking a person to confirm themselves answers, and a declined application or registration stays,
# one figure the privacy notice states; a row stores the deadline it was given, so raising this moves no mailed link.
type FLConfirmationDeadlineDays = Literal[14]
CONFIRMATION_DEADLINE_DAYS: Final[FLConfirmationDeadlineDays] = 14

# A club's short name, on the public application and the admin payloads alike: both tiers refuse at
# one ceiling. `name` reaches the junction row, every fixture side and the league table.
TEAM_NAME_MAX_LENGTH: Final = 60
# The school's official name, which stands on its own page rather than in a table cell, so it takes
# the place suffix a short name drops -- "… Kooperative Gesamtschule der Stadt Frankfurt am Main".
TEAM_FULL_NAME_MAX_LENGTH: Final = 120

# Published as a schema of its own: the generated module holding the pattern is server-only, so the frontend's control
# caps a code at a constant of its own, which is checked against this alias.
type FLTeamShorthandLength = Literal[3]
TEAM_SHORTHAND_LENGTH: Final[FLTeamShorthandLength] = 3

# `saisons._id` is the string every `saison_id` references, so a width only one model moved breaks every row pointing
# at it.
SAISON_ID_LENGTH: Final = 4

# The most rows one list read takes: no request names a page size, so a list is cut here and a whole read refuses a set past it.
LIST_LIMIT_DEFAULT: Final = 1024

# How long the action log keeps a row from the write it recorded, in years, and as a plain year of seconds for the
# index's `expireAfterSeconds`, which counts no calendar months.
type FLActionLogRetentionYears = Literal[1]
ACTION_LOG_RETENTION_YEARS: Final[FLActionLogRetentionYears] = 1
ACTION_LOG_ENTRY_RETENTION_SECONDS: Final = ACTION_LOG_RETENTION_YEARS * 365 * 24 * 60 * 60

# One page of the Protokoll. Published as a schema of its own: „Weitere 50 laden“ states the figure, and the frontend
# checks its constant against this alias.
type FLActionLogPageSize = Literal[50]
ACTION_LOG_PAGE_SIZE: Final[FLActionLogPageSize] = 50

# How many years a ban runs past the one it was entered in, to its last day, 31 December.
type FLBanDurationYears = Literal[5]
BAN_DURATION_YEARS: Final[FLBanDurationYears] = 5

# How long the new mailbox's link of an address change stands, as NIST SP 800-63B-4 `#issuedrecovery` caps an emailed
# recovery code at 24 hours.
type FLAddressChangeValidHours = Literal[24]
ADDRESS_CHANGE_VALID_HOURS: Final[FLAddressChangeValidHours] = 24

# A lost-mailbox change waits this long after its confirmation, the address
# on file free to stop it: a school week and its weekends, past any holiday weekend three days fit inside.
type FLAddressChangeWaitingPeriodDays = Literal[7]
ADDRESS_CHANGE_WAITING_PERIOD_DAYS: Final[FLAddressChangeWaitingPeriodDays] = 7

# Published as schemas of their own, so a bound moved here alone fails the frontend's type check rather than a mail
# stating a figure the backend does not keep.
ADDRESS_CHANGE_BOUNDS: Final = (FLAddressChangeValidHours, FLAddressChangeWaitingPeriodDays)

# The largest squad a season's `max_kader_size` may set.
KADER_SIZE_MAX: Final = 50

# How long an addition waits: it may name a mistyped mailbox, so every holder has a day to read of it and reach the owner
# before it opens the league's personal data.
type FLGrantWaitHours = Literal[24]
GRANT_WAIT_HOURS: Final[FLGrantWaitHours] = 24

GRANT_BOUNDS: Final = (FLGrantWaitHours,)

# How long an ended change's record is kept, holding no address, so each link answers what became of it.
ADDRESS_CHANGE_RETENTION_DAYS: Final = 30

# How long a mailbox's document outlives the last press naming it: far past a transaction's life, the one thing it must
# outlast, and a document gone costs the next press an insert, which conflicts as the update does.
type FLMailboxAnchorRetentionHours = Literal[1]
MAILBOX_ANCHOR_RETENTION_HOURS: Final[FLMailboxAnchorRetentionHours] = 1
MAILBOX_ANCHOR_RETENTION_SECONDS: Final = MAILBOX_ANCHOR_RETENTION_HOURS * 60 * 60

# Published as schemas of their own: the privacy notice states each, and the frontend checks its constants against them.
RETENTION_BOUNDS: Final = (FLActionLogRetentionYears, FLMailboxAnchorRetentionHours)

# A row stores the deadline it was given, so raising this moves no request already sent.
type FLSpielbestaetigungDeadlineDays = Literal[7]
SPIELBESTAETIGUNG_DEADLINE_DAYS: Final[FLSpielbestaetigungDeadlineDays] = 7
# How long before its deadline a fixture's parties are first asked about it; a fixture moved after they were asked is
# asked about again at once, however far out.
type FLSpielRequestLeadDays = Literal[14]
SPIEL_REQUEST_LEAD_TIME_DAYS: Final[FLSpielRequestLeadDays] = 14
# The one reminder falls this many days before a team row's deadline.
type FLSpielReminderDays = Literal[3]
SPIEL_REMINDER_DAYS: Final[FLSpielReminderDays] = 3

# A line-up's three marks counted back from the kick-off, the reminder, the overdue mark and the lock: the first two in
# days at the kick-off's Berlin clock time, so a team reads the same hour all year, and the lock in real hours.
type FLAufstellungReminderDays = Literal[2]
AUFSTELLUNG_REMINDER_DAYS: Final[FLAufstellungReminderDays] = 2
type FLAufstellungDueDays = Literal[1]
AUFSTELLUNG_DUE_DAYS: Final[FLAufstellungDueDays] = 1
type FLAufstellungLockHours = Literal[1]
AUFSTELLUNG_LOCK_HOURS: Final[FLAufstellungLockHours] = 1

# Each mark inside the one before it, the lock inside the 23 real hours a day back across the spring clock change makes
# of the due mark.
if not (AUFSTELLUNG_LOCK_HOURS < 24 * AUFSTELLUNG_DUE_DAYS - 1 and AUFSTELLUNG_DUE_DAYS < AUFSTELLUNG_REMINDER_DAYS):
    raise RuntimeError("A line-up's marks nest: the lock inside the due mark, the due mark inside the reminder's.")

# How long a confirmed registration waits before its team's signatories are reminded of it.
type FLRegistrierungReminderDays = Literal[3]
REGISTRIERUNG_REMINDER_DAYS: Final[FLRegistrierungReminderDays] = 3

# Published as schemas of their own: the team's guide states each, and the frontend checks its constants against them.
GUIDE_BOUNDS: Final = (
    FLSpielbestaetigungDeadlineDays,
    FLSpielRequestLeadDays,
    FLSpielReminderDays,
    FLAufstellungReminderDays,
    FLAufstellungDueDays,
    FLAufstellungLockHours,
    FLRegistrierungReminderDays,
)

# A missing report's one reminder, in days after the kick-off at its Berlin clock time: owed from the first to the second,
# an end that keeps a pass from owing it afresh once the Postausgang erased the first one's row.
BERICHT_REMINDER_DAYS: Final = 1
BERICHT_REMINDER_END_DAYS: Final = 7

# Published as a schema of its own, so the line-up editor's cap is checked against it.
type FLAufstellungStartersMax = Literal[11]
AUFSTELLUNG_STARTERS_MAX: Final[FLAufstellungStartersMax] = 11

# The age a referee consents at, its own constant though the numbers agree, the floors being separate judgements.
type FLSchiedsrichterMinAgeYears = Literal[16]
SCHIEDSRICHTER_MIN_AGE_YEARS: Final[FLSchiedsrichterMinAgeYears] = 16

# The age a pupil consents at, its own constant though the numbers agree, the floors being separate judgements.
type FLRegistrierungMinAgeYears = Literal[16]
REGISTRIERUNG_MIN_AGE_YEARS: Final[FLRegistrierungMinAgeYears] = 16

# Published as schemas of their own: the consent pages state each figure, and the frontend checks its constants
# against these aliases.
AGE_AND_CONFIRMATION_BOUNDS: Final = (
    FLConfirmationDeadlineDays,
    FLBewerbungKontaktMinAgeYears,
    FLSchiedsrichterMinAgeYears,
    FLRegistrierungMinAgeYears,
)

# The frontend's administrator cap, NIST SP 800-63B-4 §2.2.3's AAL2 overall timeout, which the backend holds too lest it
# honour a session the frontend believes gone.
type FLAdminWindowHours = Literal[24]
ADMIN_WINDOW_HOURS: Final[FLAdminWindowHours] = 24

# The frontend ends a person's session this long after its sign-in however recently it was used, and
# the backend refuses a person-lane token whose sign-in is older, lest it honour a session the frontend believes gone.
type FLPersonWindowDays = Literal[30]
PERSON_WINDOW_DAYS: Final[FLPersonWindowDays] = 30

# Published as schemas of their own: the frontend ends its sessions at these figures, so a window moved here alone
# fails the frontend's type check rather than the two tiers ending a session apart.
SESSION_BOUNDS: Final = (FLAdminWindowHours, FLPersonWindowDays)
