from datetime import datetime
from typing import Annotated, Final, Literal, Self, get_args

from pydantic import AwareDatetime, BaseModel, Field, StringConstraints, computed_field, model_validator

from app.api.grants.schemas import FLGrantChange, FLGrantNoticeStage
from app.api.photos.schemas import FLReportReason
from app.api.registrierungen.schemas import FLRegistrierungDecisionReason
from app.core.collections import Collection
from app.shared.schemas.custom import SINGLE_LINE_PATTERN, CustomDateString, CustomNonEmptyString, CustomObjectId, CustomTimeString
from app.shared.schemas.kontakt import CustomEmail, CustomStoredAddress
from app.shared.schemas.literals import (
    FLAustrittType,
    FLGruppenNames,
    FLKontaktSeat,
    FLSpielSide,
    FLTrikotFarbe,
)
from app.shared.schemas.responses import BasePayload, BaseReadModel

# A mail's data carries the facts its builder renders and never a sentence.

# The mails `POST /outbox/sign_in` takes, on `BaseModel` as that payload declares them; a secret rides in the row's
# `secret`, never here.


class FLSignInCodeData(BaseModel):
    kind: Literal["sign_in_code"]


class FLAddressCodeData(BaseModel):
    """The code either mailbox of a person's own address change is mailed."""

    kind: Literal["address_code"]
    mailbox: Literal["previous", "new"]


class FLPasskeyData(BaseModel):
    kind: Literal["passkey_added", "passkey_erased"]
    instant: AwareDatetime


class FLAccountErasureData(BaseModel):
    kind: Literal["account_erasure"]


class FLDeletionNoticeData(BaseModel):
    """The one deletion notice, to a person who confirmed what went: an application's owed by a league write, an account's here."""

    kind: Literal["deletion_notice"]
    # The season of the application that went; null where the person's account went.
    saison_id: str | None


FLOutboxSignInData = Annotated[
    FLSignInCodeData | FLAddressCodeData | FLPasskeyData | FLAccountErasureData | FLDeletionNoticeData, Field(discriminator="kind")
]


class FLBanData(BaseReadModel):
    """The ban's own notice, the one mail a ban does not stop."""

    kind: Literal["ban"]
    ban_reason: str
    last_day: CustomDateString


class FLGrantData(BaseReadModel):
    """One step of what changes who holds the administration, as every holder in effect and the person named are told it."""

    kind: Literal["grant"]
    change: FLGrantChange
    stage: FLGrantNoticeStage
    # The grant's address, or the old address of an address change; null once that person is erased.
    address: str | None
    # An address change's new address, masked, null on every other change.
    new_address: str | None
    # When what waits takes effect, on a start alone.
    effective_from: AwareDatetime | None
    # Whom this copy reaches, as each recipient's copy is composed: the person the notice is about, and the owner.
    concerned: bool
    owner: bool


# What a person ends that a holder carries out by hand: no code reaches the WhatsApp groups, Instagram, or the photos and
# videos already shown on the website, while the name there goes with the next read.
type FLWithdrawalNoticeChoice = Literal["website_media", "instagram_name", "instagram_media", "whatsapp"]


class FLWithdrawalNoticeSeat(BaseReadModel):
    """The club a person is named with, by its name on that season's row or on the application, and the season."""

    team: str
    saison_id: str


class FLWithdrawalNoticeData(BaseReadModel):
    """Every holder's word that a person ended a consent a holder carries out by hand."""

    kind: Literal["withdrawal_notice"]
    # The person as their record names them, the name an administrator reads on its page.
    name: str
    # Whether the consents stood on the person's entry as a referee, which the notice then names in place of a club.
    as_schiedsrichter: bool
    # Null where the person's record leads to no club in any season, as a referee entered without one.
    seat: FLWithdrawalNoticeSeat | None
    # The number a WhatsApp group shows a member by; null unless WhatsApp is among `withdrawn`.
    phone: str | None
    withdrawn: list[FLWithdrawalNoticeChoice] = Field(min_length=1)
    # Whether another entry of the person still allows WhatsApp, so they stay in the groups they are in by that one.
    whatsapp_elsewhere: bool
    # Set where the person's data was erased, which ended every consent of `withdrawn` with its records.
    erased: bool
    # The act's German day, which the deadline the notice names counts from, however late the outbox hands it out.
    withdrawn_on: CustomDateString


class FLAddressChangeLinkData(BaseReadModel):
    """The new mailbox's link to confirm an address change, minted at the hand-out into the change's `token_hashes`."""

    kind: Literal["address_change_link"]


class FLAddressChangeNoticeData(BaseReadModel):
    """The address on file's mail about an address change, its stop link minted at the hand-out into `stop.token_hashes`."""

    kind: Literal["address_change_notice"]


class FLAddressChangeEffectiveData(BaseReadModel):
    """The replaced address's notice that the change took effect."""

    kind: Literal["address_change_effective"]
    # The effect's own instant.
    instant: AwareDatetime


class FLAddressChangeDiscardedData(BaseReadModel):
    """The new mailbox's notice that a confirmed change did not take effect: never why, nor the address on file."""

    kind: Literal["address_change_discarded"]


class FLSchiedsrichterConfirmationData(BaseReadModel):
    """A referee's confirmation link, owed by their entry, a corrected address, a re-send or their return."""

    kind: Literal["schiedsrichter_confirmation"]
    # The link's last day, the one date the mail states.
    deadline: CustomDateString
    # The name of the club whose contact person entered the referee, which the mail opens on; null for the league's entry.
    team: str | None


class FLSpielMailAppointment(BaseReadModel):
    """A fixture's slot as a mail names it: its two sides in the fixture's order, its day and its hour."""

    team1: str
    team2: str
    date: CustomDateString
    time: CustomTimeString


class FLSpielMailAnsetzung(FLSpielMailAppointment):
    """A fixture as a mail asking about it states it, its ground among the rest."""

    # The ground's name; null where nobody assigned one.
    spielort: str | None
    # What everybody coming has to know at the ground.
    spielort_note: str | None


class FLSpielRequestData(BaseReadModel):
    """A club's request to confirm a fixture, or the reminder of it, each leading to the club's own pages."""

    kind: Literal["spiel_request", "spiel_reminder"]
    # The reader's own club, one of the two sides.
    team: str
    # That club and the fixture's season, which name the team's own pages: the reader answers there, signed in.
    team_id: CustomObjectId
    saison_id: str
    spiel_nr: int
    ansetzung: FLSpielMailAnsetzung
    # The row's stored deadline, which a reminder repeats.
    deadline: CustomDateString
    # Exact as a float, since each cost is whole euros; the fee's half is null while no referee is booked.
    kostenanteil_mietpreis: float
    kostenanteil_payment: float | None
    kostenanteil_due_on: CustomDateString
    # The slot the club was last told, where it is another, so this is the one mail telling it of the move.
    moved_from: FLSpielMailAppointment | None
    # Whether the club was last told the fixture is off, which takes place at its day and hour after all: this is the one mail telling it.
    reinstated: bool
    # Whether the ground is another than the one the club was last told; false where it was taken away.
    spielort_changed: bool
    # An earlier request asked about this fixture, so the club may have paid; false on a reminder.
    asked_again: bool


class FLSpielKostenanteilData(BaseReadModel):
    """A club's share of a fixture's costs after a change, its half of the booked referee's fee included."""

    kind: Literal["spiel_kostenanteil"]
    # The reader's own club, one of the two sides.
    team: str
    spiel_nr: int
    ansetzung: FLSpielMailAnsetzung
    # The request's three facts, named as there, the fee's half never null here.
    kostenanteil_mietpreis: float
    kostenanteil_payment: float
    kostenanteil_due_on: CustomDateString


class FLSpielEinteilungData(BaseReadModel):
    """A referee's word that they are booked onto a fixture, which they answer on their own panel."""

    kind: Literal["spiel_einteilung"]
    ansetzung: FLSpielMailAnsetzung
    # The whole fee agreed for this fixture, in euros.
    payment: int
    # All three as a club's request holds them.
    moved_from: FLSpielMailAppointment | None
    reinstated: bool
    spielort_changed: bool


class FLSpielMovedData(BaseReadModel):
    """A party's word that a fixture left the slot it was asked about or last told of, owed where no request about its new slot goes now.

    Where the new slot is asked at once, the request about it carries the move instead.
    """

    kind: Literal["spiel_moved"]
    # The slot the party was asked about or last told of, which no longer stands.
    appointment: FLSpielMailAppointment
    # The slot the fixture holds now, its ground among the rest, null where it holds no day, hour or second side yet, or
    # the party is no longer one of its parties.
    moved_to: FLSpielMailAnsetzung | None
    # Whether the new slot's ground is another than the one the party was last told; false where there is no new slot or
    # the ground was taken away.
    spielort_changed: bool
    # Whether the party is still one of the fixture's, so a notice naming no new slot tells of a move rather than that
    # the request no longer holds. It promises no later mail either way.
    stays: bool


# The events a fixture's call-off notice is sent for: an abandonment, a declared loss, and a no-show entered on or after
# its day decide the fixture, which owes its parties no notice.
type FLSpielNoticeEvent = Literal["ausgefallen", "annulliert", "nichtantreten_team1", "nichtantreten_team2"]


class FLSpielNoticeData(BaseReadModel):
    """A party's word that a fixture it was asked about will not be played: the slot it was asked about or last told of, and the event."""

    kind: Literal["spiel_cancelled"]
    appointment: FLSpielMailAppointment
    sonderereignis: FLSpielNoticeEvent


class FLSpielReinstatedData(BaseReadModel):
    """A party's word that a fixture whose call-off it was told of takes place after all, at the day and hour it was told.

    It promises no later mail: whether the slot is asked about again is the mint's to judge.
    """

    kind: Literal["spiel_reinstated"]
    appointment: FLSpielMailAppointment


class FLSpielEinteilungLiftedData(BaseReadModel):
    """A referee's word that they were taken off a fixture after being told of it: the slot they were told of."""

    kind: Literal["spiel_einteilung_lifted"]
    appointment: FLSpielMailAppointment


class FLSpielVorschlagDiscardedData(BaseReadModel):
    """A club's word that the league kept the date it declined and proposed another for: the slot that stands."""

    kind: Literal["spiel_vorschlag_discarded"]
    appointment: FLSpielMailAppointment


class FLAufstellungReminderData(BaseReadModel):
    """A club's one reminder that it has entered no line-up for a fixture: the pairing, the kick-off and the ground, and where it is entered."""

    kind: Literal["aufstellung_reminder"]
    # The reader's own club, one of the two sides.
    team: str
    # That club and the fixture's season, which name the team's own pages: the reader enters it there, signed in.
    team_id: CustomObjectId
    saison_id: str
    ansetzung: FLSpielMailAnsetzung
    # Carried, so the mail states the moment and no builder counts the days a second time.
    due_at: AwareDatetime


class FLBerichtReminderData(BaseReadModel):
    """A referee's one reminder that a match they officiated has no report yet: the match, and where its report is written."""

    kind: Literal["bericht_reminder"]
    # The match and its season, which name the report's own page: the reader writes it there, signed in.
    spiel_id: CustomObjectId
    saison_id: str
    ansetzung: FLSpielMailAnsetzung


class FLSpielMailEntry(BaseReadModel):
    """A fixture as a mail lists it: its two sides in the fixture's order, its day and its hour where it holds them."""

    team1: str
    team2: str
    date: CustomDateString | None
    time: CustomTimeString | None


class FLSpielMailPair(BaseReadModel):
    """One count per side, in the fixture's order."""

    team1: int
    team2: int


class FLSpielMailErgebnis(BaseReadModel):
    """A result as a mail states it: the goals, and the shoot-out where one decided a level match."""

    tore: FLSpielMailPair
    elfmeterschiessen: FLSpielMailPair | None


class FLSpielAwardedData(BaseReadModel):
    """A club's word that the league declared a match it played lost for one side, owed to both clubs as the event arrives."""

    kind: Literal["spiel_awarded"]
    spiel_nr: int
    spiel: FLSpielMailEntry
    # The side the match is declared lost for, so the other is the side it counts for.
    lost_by: FLSpielSide
    # The result the award replaced, null where the match held none.
    before: FLSpielMailErgebnis | None
    after: FLSpielMailErgebnis


class FLAustrittNoticeData(BaseReadModel):
    """An opponent's word that a club left the season, owed at the exit's own write: the fixtures left open between them."""

    kind: Literal["austritt_notice"]
    # The departed club's name in that season.
    team: str
    saison_id: str
    spiele: list[FLSpielMailEntry] = Field(min_length=1)


class FLAustrittDepartedWay(BaseReadModel):
    """How a club left a season and from which day, never why."""

    type: FLAustrittType
    date: CustomDateString


class FLAustrittDepartedData(BaseReadModel):
    """The departed club's own word that it is out of the season, to its confirmed seats and its pupils, owed at the write."""

    kind: Literal["austritt_departed"]
    # The club's name in that season, as it stood before the write.
    team: str
    saison_id: str
    # Null where a replacement took the club out before the season's start, which records no exit.
    austritt: FLAustrittDepartedWay | None


class FLRegistrierungLinkData(BaseReadModel):
    """A pupil's confirmation link, owed by the submission or a corrected address."""

    kind: Literal["registrierung_confirmation"]
    # The junction row's name, else the club's: what the pupil registered for.
    team: str
    saison_id: str
    # The link's last day, the registration's stored deadline: the one date the mail states, as its page does.
    deadline: CustomDateString


class FLRegistrierungReminderData(BaseReadModel):
    """The two signatories' weekly word that confirmed pupils wait for the team's answer, and where it is given, signed in."""

    kind: Literal["registrierung_reminder"]
    team: str
    team_id: CustomObjectId
    saison_id: str
    waiting: int = Field(ge=1)


class FLRegistrierungAbsageData(BaseReadModel):
    """A team's decline, to a pupil whose address was confirmed."""

    kind: Literal["registrierung_absage"]
    team: str
    saison_id: str
    reason: FLRegistrierungDecisionReason | None


class FLKaderNoticeData(BaseReadModel):
    """A pupil's word that a club's squad holds them, admitted or brought back, or that they were ausgetragen from it."""

    kind: Literal["kader_admitted", "kader_retired"]
    # The club's name in that season.
    team: str
    saison_id: str
    # The league's release, which a pupil brought back keeps from before.
    released: bool


class FLKaderReleaseData(BaseReadModel):
    """A team's word that the league released pupils of its squad, to one confirmed contact seat, owed at the release."""

    kind: Literal["kader_released"]
    # The club's name in that season.
    team: str
    saison_id: str
    # How many squad rows this release took.
    count: int = Field(ge=1)


class FLInvitationData(BaseReadModel):
    """A team's registration link, to one confirmed contact seat, for the pupils to register through."""

    kind: Literal["invitation"]
    # The junction row's name: a seat holding two teams tells them apart by it.
    team: str
    saison_id: str
    token: CustomNonEmptyString
    # Whether a link the team's seats were mailed earlier was revoked since, so the one they hold no longer opens.
    replaces_mailed_link: bool
    # The registration window's last day, null once it has passed, past which the link still takes a Nachnominierung.
    registrierung_ends_on: CustomDateString | None


class FLBewerbungLinkData(BaseReadModel):
    """One person's confirmation link on an application: at its submission, a re-send, a correction or a reseat, or the one reminder.

    `seats` are every seat the link answers, two where the Trainer holds a second; the reminder's link joins the first.
    """

    kind: Literal["bewerbung_confirmation", "bewerbung_reminder"]
    saison_id: str
    # The person as their record names them, so whoever a forwarded mail reaches reads whose seat it asks about.
    name: str
    seats: list[FLKontaktSeat] = Field(min_length=1)
    # The day the links stop working, which the reminder repeats rather than moves.
    deadline: CustomDateString


class FLBewerbungZusageData(BaseReadModel):
    """An acceptance, to one person of the application, naming the seats they were entered for, with the administrator's note verbatim."""

    kind: Literal["bewerbung_zusage"]
    team: str
    # The club's code, which a new school first holds through this acceptance.
    shorthand: str
    saison_id: str
    # The season's first day, which the mail names as its start.
    saison_starts_on: CustomDateString
    seats: list[FLKontaktSeat] = Field(min_length=1)
    gruppe: FLGruppenNames
    # Null while no kit colour is assigned; the mail then says so rather than guessing one.
    trikot_farbe: FLTrikotFarbe | None
    note: str | None


class FLBewerbungAbsageData(BaseReadModel):
    """A decline, to one person of the application."""

    kind: Literal["bewerbung_absage"]
    team: str
    saison_id: str
    seats: list[FLKontaktSeat] = Field(min_length=1)
    # The administrator's reason verbatim, null for a person who never proved the address is theirs.
    reason: str | None


class FLBewerbungObjectionData(BaseReadModel):
    """A contact's Widerspruch, to the Ansprechperson, naming the seats it emptied."""

    kind: Literal["bewerbung_objection"]
    saison_id: str
    seats: list[FLKontaktSeat] = Field(min_length=1)
    declined: list[FLKontaktSeat] = Field(min_length=1)
    # The application's last day; null where a Trainer alone declined, whose seat it stands without.
    deadline: CustomDateString | None


class FLKontaktLinkData(BaseReadModel):
    """One person an administrator seated on a team's season row, asked to confirm."""

    kind: Literal["kontakt_confirmation"]
    saison_id: str
    # The team's name in that season, which is the school the reader is asked about.
    schule: str
    # The person as their record names them, so whoever a forwarded mail reaches reads whose seat it asks about.
    name: str
    seats: list[FLKontaktSeat] = Field(min_length=1)
    deadline: CustomDateString


class FLReportData(BaseReadModel):
    """One step of a picture's report, as the person who reported it is told it."""

    kind: Literal["report"]
    stage: Literal["received", "removed", "kept"]


class FLReportNoticeData(BaseReadModel):
    """The owner's word that a picture was reported, naming neither the picture nor the reporter."""

    kind: Literal["report_notice"]
    reason: FLReportReason


class FLPictureRemovedData(BaseReadModel):
    """A pupil's own photo or a club's logo the administration removed, with the reason its person is owed."""

    kind: Literal["picture_removed"]
    object: Literal["photo", "logo"]
    reason: FLReportReason


FLOutboxData = Annotated[
    FLSignInCodeData
    | FLAddressCodeData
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
    | FLSpielKostenanteilData
    | FLSpielEinteilungData
    | FLSpielMovedData
    | FLSpielNoticeData
    | FLSpielReinstatedData
    | FLSpielEinteilungLiftedData
    | FLSpielVorschlagDiscardedData
    | FLAufstellungReminderData
    | FLBerichtReminderData
    | FLSpielAwardedData
    | FLAustrittNoticeData
    | FLAustrittDepartedData
    | FLRegistrierungLinkData
    | FLRegistrierungReminderData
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
    | FLPictureRemovedData,
    Field(discriminator="kind"),
]

# Every member's `kind`, spelled again as one closed set for the row's own field, which outlives its data.
type FLOutboxKind = Literal[
    "sign_in_code",
    "address_code",
    "passkey_added",
    "passkey_erased",
    "account_erasure",
    "ban",
    "grant",
    "withdrawal_notice",
    "address_change_link",
    "address_change_notice",
    "address_change_effective",
    "address_change_discarded",
    "schiedsrichter_confirmation",
    "spiel_request",
    "spiel_reminder",
    "spiel_kostenanteil",
    "spiel_einteilung",
    "spiel_moved",
    "spiel_cancelled",
    "spiel_reinstated",
    "spiel_einteilung_lifted",
    "spiel_vorschlag_discarded",
    "aufstellung_reminder",
    "bericht_reminder",
    "spiel_awarded",
    "austritt_notice",
    "austritt_departed",
    "registrierung_confirmation",
    "registrierung_reminder",
    "registrierung_absage",
    "kader_admitted",
    "kader_retired",
    "kader_released",
    "invitation",
    "bewerbung_confirmation",
    "bewerbung_reminder",
    "bewerbung_zusage",
    "bewerbung_absage",
    "deletion_notice",
    "bewerbung_objection",
    "kontakt_confirmation",
    "report",
    "report_notice",
    "picture_removed",
]


_MEMBER_KINDS = {kind for member in get_args(get_args(FLOutboxData)[0]) for kind in get_args(member.model_fields["kind"].annotation)}
if set(get_args(FLOutboxKind.__value__)) != _MEMBER_KINDS:
    raise RuntimeError("`FLOutboxKind` and the members of `FLOutboxData` name different kinds: add the kind to both.")

# `open` until a hand-out's report or the deadline settles it; each other state is final.
type FLOutboxRowState = Literal["open", "sent", "held", "barred", "dropped", "abandoned"]

# What the provider reports about a message it accepted. `sent` is the row's own state and no event's.
type FLOutboxDeliveryState = Literal["delivered", "delayed", "undeliverable", "suppressed", "complaint"]

# The reports a reader of a seat's delivery takes as the mail not having arrived: refused by the provider's suppression
# list, bounced for good, or marked as spam.
UNDELIVERABLE: Final[frozenset[FLOutboxDeliveryState]] = frozenset({"undeliverable", "suppressed", "complaint"})

# The provider's own token for a refusal, bounded and on one line, never its prose.
CustomDeliveryReason = Annotated[str, StringConstraints(max_length=128, pattern=SINGLE_LINE_PATTERN)]


class FLOutboxReference(BaseModel):
    """The record a mail is about, and the contact seat on it where the record has seats: what a delivery state is read by."""

    collection: Collection
    id: CustomObjectId
    seat: FLKontaktSeat | None


class FLOutboxLink(BaseModel):
    """Where the hand-out stores the hash of the link it mints, and what the record must still say for it to mint one."""

    # The dotted path of each `token_hashes` array the link answers through: one per seat, a person holding two seats
    # being sent one link for both.
    paths: list[Annotated[str, StringConstraints(pattern=r"^([a-z_]+\.)*token_hashes$")]] = Field(min_length=1)
    # The paths of the recipient's address on the record, the link minting only while each still holds the row's `to` and
    # the mail dropped otherwise.
    addresses: list[Annotated[str, StringConstraints(pattern=r"^[a-z_]+(\.[a-z_]+)*$")]] = Field(min_length=1)
    # Set where the fresh link supersedes every link the arrays held; clear where the earlier ones stay valid beside it.
    replaced: bool


class FLOutboxTeam(BaseModel):
    """The club whose contact seats a mail goes to, by its season row: handed out only while a confirmed seat holds its address."""

    saison_id: str
    team_id: CustomObjectId


class FLOutboxDelivery(BaseModel):
    state: FLOutboxDeliveryState


class FLOutboxStatus(BaseReadModel):
    """What became of the last mail owed about one record and seat, as an editor reads it beside the link."""

    state: FLOutboxRowState
    delivery: FLOutboxDelivery | None

    @computed_field
    @property
    def undeliverable(self) -> bool:
        """Whether the mail did not arrive: given up, or refused, suppressed or marked as spam by its recipient."""

        return self.state == "abandoned" or (self.delivery is not None and self.delivery.state in UNDELIVERABLE)


class FLOutboxRow(BaseModel):
    """One owed mail as `outbox` stores it."""

    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    key: str
    kind: FLOutboxKind
    # Folded, as the erasure finds a person's mail by the fold.
    to: CustomStoredAddress
    # Both removed by the row's final state, after which only its delivery is read.
    data: FLOutboxData | None = Field(default=None)
    # Ciphertext the backend cannot read, under the frontend's key.
    secret: str | None = Field(default=None)
    # Null on a sign-in mail, which no league record holds.
    reference: FLOutboxReference | None
    link: FLOutboxLink | None
    # Null on every mail but one to a club's contact seats.
    team: FLOutboxTeam | None
    state: FLOutboxRowState
    recorded_at: datetime
    # The last moment a hand-out may send the mail; a row still open after it is given up.
    deadline: datetime
    erase_at: datetime
    lease: str | None
    leased_until: datetime | None
    # How many claims have handed the row out; each claim raises it in its own transaction.
    attempts: int = Field(ge=0)
    # The provider's own name for the refusal the last failed send met; null where no send failed. Prefixed because a
    # record's top level holds no bare `reason`, the bracket fault's discriminator.
    delivery_reason: str | None
    delivery: FLOutboxDelivery | None

    # The defaults above spare a settled row alone: the hand-out reads both keys off an open row, and one stored without
    # either fails every claim behind it. Judged by the keys the stored row holds, as a default fills a missing one.
    @model_validator(mode="after")
    def an_open_row_stores_its_data_and_secret(self) -> Self:
        if self.state == "open" and not {"data", "secret"} <= self.model_fields_set:
            raise ValueError("An open row stores its data and its secret.")

        return self


class FLOutboxHandoutPayload(BasePayload):
    """When the calling drain began: a mail handed back since then waits for the next drain, so each drain tries a mail once."""

    began_at: AwareDatetime


class FLOutboxHandout(BaseReadModel):
    """One owed mail a claim hands out, server to server alone: it names its recipient and may carry a live link or secret."""

    id: CustomObjectId
    to: str
    data: FLOutboxData
    # The raw link token minted for this hand-out, whose hash alone the record keeps; null on a mail carrying no link.
    token: str | None
    secret: str | None
    # This hand-out's number, keying the send as `outbox/<id>/<attempt>`, since each hand-out mints its own link and the
    # provider refuses one key for two bodies.
    attempt: int = Field(ge=1)


class FLOutboxHandoutResponse(BaseReadModel):
    """The owed mails one claim holds, oldest first; `lease` is null exactly where it holds none."""

    lease: str | None
    mails: list[FLOutboxHandout]
    # Rows this claim gave up past their deadline, which no report will count.
    abandoned: int = Field(ge=0)


type FLOutboxResultKind = Literal["sent", "retry", "abandon", "held"]


class FLOutboxResultPayload(BasePayload):
    """The outcome of one handed-out mail's send, reported as the send returns."""

    lease: CustomNonEmptyString
    id: CustomObjectId
    result: FLOutboxResultKind
    # The provider's own name for the refusal a failed send met, the row's one record of why.
    delivery_reason: CustomDeliveryReason | None

    # Only a failed send names a refusal, and one that never reached the provider names none.
    @model_validator(mode="after")
    def only_a_failed_send_names_a_refusal(self) -> Self:
        if self.delivery_reason is not None and self.result not in ("retry", "abandon"):
            raise ValueError("Only a failed send names a refusal.")

        return self


type FLOutboxSettledState = Literal["sent", "held", "abandoned"]

# A settled state, `repeated` for a mail handed back to wait, or `ignored` for an id this claim does not hold: unknown,
# settled already, or claimed since by another drain.
type FLOutboxResultOutcome = Literal["sent", "held", "abandoned", "repeated", "ignored"]


class FLOutboxResultResponse(BaseReadModel):
    """What one report settled."""

    outcome: FLOutboxResultOutcome


class FLOutboxSignInPayload(BasePayload):
    """One mail of the sign-in library, owed to the address it names."""

    to: CustomEmail
    data: FLOutboxSignInData
    # Encrypted by the frontend before it leaves it, under a key the backend never holds: the code, or the deletion token.
    secret: Annotated[str, StringConstraints(min_length=1, max_length=4096)] | None
    # When what the mail carries stops working: its last send and its deletion both. Required beside a secret.
    valid_until: AwareDatetime | None

    @model_validator(mode="after")
    def a_secret_names_when_it_lapses(self) -> Self:
        if self.secret is not None and self.valid_until is None:
            raise ValueError("A secret names when it lapses.")

        return self


class FLOutboxEventPayload(BasePayload):
    """One delivery event about a message the provider accepted, named by the row the message was sent from."""

    # The row's own id, which the send carries as a tag and the provider echoes on every event, so an event arriving
    # before the send's report finds its row all the same.
    id: CustomObjectId
    # The order of states decides which event stands, never the order of the provider's stamps.
    state: FLOutboxDeliveryState


class FLOutboxEventResponse(BaseReadModel):
    """Whether the event reached a row; false where no row has the id, or the row's state may not follow into it.

    False rather than a refusal: the provider repeats a settled event for hours if anything but a success answers it.
    """

    applied: bool
