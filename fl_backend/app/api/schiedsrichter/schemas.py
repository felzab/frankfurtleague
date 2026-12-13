from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, model_validator

from app.api.outbox.schemas import FLOutboxStatus
from app.api.saisons.schemas import FLTeamPageSpiel
from app.api.spielbestaetigungen.schemas import FLSpielbestaetigungSchiedsrichterState
from app.api.spiele.schemas import FLSpielJoinedAdmin
from app.api.spieler.schemas import FLEinwilligung
from app.api.teams.schemas import FLTeamEntryTeam
from app.core.crud import Anchored
from app.shared.schemas.confirmation import CustomToken, FLConfirmation, FLConfirmationViewExpired
from app.shared.schemas.custom import (
    PHONE_REGEX,
    CustomDateString,
    CustomNonEmptyString,
    CustomObjectId,
    CustomOptionalDateString,
    CustomVersion,
)
from app.shared.schemas.einwilligung import FLSchiedsrichterTextVersions, cite_their_kind
from app.shared.schemas.kontakt import CustomEmail, CustomKontaktName, CustomStoredAddress, FLKontakt, FLKontaktPayload
from app.shared.schemas.literals import FLConfirmationState, FLEinwilligungScope
from app.shared.schemas.responses import BasePayload, BaseReadModel


class _SchiedsrichterWritable(BaseModel):
    """What the editor's save writes, wholesale, so no field here takes a default."""

    kontakt: FLKontakt
    # Null while the referee has not confirmed, each set by their own confirmation, and both stand or are null together:
    # the referee gives their name, and the save refuses one before it and refuses taking one away after.
    first_name: str | None
    last_name: str | None
    # The club the referee belongs to, null for one belonging to none: the booking refuses its own club's matches.
    team_id: CustomObjectId | None
    # The last day of the licence an administrator saw live, null until one has.
    schein_expires_on: CustomOptionalDateString


# No `id` on any payload: the path names the referee, the body describes the change (RFC 5789).
class FLPostSchiedsrichterPayload(BasePayload):
    """The league's entry: the address the referee confirms at, who gives the rest of their details themselves."""

    email: CustomEmail
    team_id: CustomObjectId | None
    default_payment: int = Field(ge=0)


class FLPatchSchiedsrichterPayload(_SchiedsrichterWritable, BasePayload):
    # Tightened on the write side alone: a read model refusing a stored name would answer 500 for the whole list over one row.
    first_name: CustomKontaktName | None
    last_name: CustomKontaktName | None
    # Tightened here for the same reason.
    kontakt: FLKontaktPayload
    # Never null on the save: the licence is looked at on this save alone, and a referee booked takes a looked-at licence,
    # so every referee a booking can name has a fee.
    default_payment: int = Field(ge=0)
    # The `version` the editor was served, required: a save checked against nothing overwrites a rival's unseen.
    version: CustomVersion


class FLSchiedsrichterMint(BaseModel):
    """The confirmation link a write owed the referee, which the Postausgang mints and mails: never the link itself."""

    # The address the mail is owed to, read in the write's own transaction, so the answer names the mailbox the link
    # goes to rather than one a rival save has replaced.
    email: CustomNonEmptyString


class FLSchiedsrichter(_SchiedsrichterWritable, BaseReadModel):
    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    # Null only for a club's entry before an administrator's first save, which the save requires.
    default_payment: Annotated[int, Field(ge=0)] | None
    # On no payload: the save stamps who looked and when on every save moving `schein_expires_on`, and nulls both with it.
    # Who is the administrator's address, as the log's `by` holds it, until the next look or an erasure of that address.
    schein_seen_by: str | None
    schein_seen_at: datetime | None
    # On no payload: the club whose seat entered the referee, null for the league's entry. It stays the entering club
    # whatever `team_id` becomes, so the club's card and the mail's opening name who typed the address.
    entered_by_team_id: CustomObjectId | None
    # On no payload: deactivation goes through the delete endpoint, which stamps the date itself.
    inactive_since: CustomOptionalDateString
    # On no payload: the create owes the first link, and every later one restarts it.
    confirmation: FLConfirmation
    # On no payload, each stored null until it holds a value: the create stores no record or birthdate before
    # confirmation.
    einwilligung: FLEinwilligung | None
    birth_date: CustomOptionalDateString
    # The writes counted so far, which the editor's save sends back.
    version: int


class FLSchiedsrichterConfirmationRecord(FLConfirmation):
    """One referee's confirmation bookkeeping as `schiedsrichter` stores it, its links' hashes with it."""

    # Empty until the hand-out mints the link the write owed; each hand-out's link replaces the one before it.
    token_hashes: list[str]


class FLSchiedsrichterKontakt(FLKontakt):
    """A referee's channel as the administration reads it."""

    # Required as the record requires it, and with no rule: a stored row may hold an address the rule refuses, and it
    # reads rather than answering 500 for the whole list.
    email: str


class FLSchiedsrichterKontaktRecord(FLSchiedsrichterKontakt):
    """A referee's channel as stored: the address in the fold every lookup of the referee compares, which the read-back holds."""

    # Required as the payloads require it: every referee is entered by their address, which is how the person learns of
    # it.
    email: CustomStoredAddress


class FLSchiedsrichterRecord(FLSchiedsrichter, Anchored):
    """A referee as `schiedsrichter` stores them."""

    kontakt: FLSchiedsrichterKontaktRecord
    confirmation: FLSchiedsrichterConfirmationRecord

    @model_validator(mode="after")
    def _cites_a_schiedsrichters_wordings(self) -> Self:
        if self.einwilligung is not None:
            cite_their_kind(self.einwilligung.evidence, FLSchiedsrichterTextVersions)
        return self


type FLScheinState = Literal["valid", "missing"]


def schein_state_of(*, expires_on: str | None, today: str) -> FLScheinState:
    """Whether a referee's licence stands on `today`: seen live and running through that day, else missing, as never seen."""

    return "valid" if expires_on is not None and today <= expires_on else "missing"


class FLSchiedsrichterAdminRow(BaseReadModel):
    """One referee as the administration's list shows them: the name, where the entry stands, and how to reach them."""

    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    # The two names joined, or the address while the referee has not given them, which the list sorts them by.
    name: CustomNonEmptyString
    kontakt: FLSchiedsrichterKontakt
    inactive_since: CustomOptionalDateString
    # Judged on the read by the rule the link refuses on, at the server's date, so no page compares a deadline to a
    # clock of its own. The link page's states: an objection erases the entry, so none stands objected.
    state: FLConfirmationState
    # Judged on the read at the server's date, as `state` is.
    schein_state: FLScheinState


class FLSchiedsrichterAnswer(BaseReadModel):
    """What a referee answered through their link, as the administration reads it: the day and the two choices, never the evidence."""

    confirmed_at: CustomDateString
    scope: FLEinwilligungScope
    media: bool


class FLSchiedsrichterAdmin(FLSchiedsrichterAdminRow):
    """One referee as their editor reads them: the list's row, the fields the save writes, and the link's days.

    No birthdate: it is asked once for the age check, and no page of the administration shows it.
    """

    # The editor's two boxes, where every other read serves `name` alone.
    first_name: str | None
    last_name: str | None
    team_id: CustomObjectId | None
    schein_expires_on: CustomOptionalDateString
    # Who looked at the licence and when, which the editor shows and its save stamps.
    schein_seen_by: str | None
    schein_seen_at: datetime | None
    default_payment: int | None
    # The writes counted so far, which the editor's save sends back.
    version: int
    confirmation: FLConfirmation
    # Null until the referee confirms.
    einwilligung: FLSchiedsrichterAnswer | None


class FLSchiedsrichterListResponse(BaseReadModel):
    schiedsrichter: list[FLSchiedsrichterAdminRow]
    # What the create dialog's „Team“ picker offers: every club still in the league, in name order.
    teams: list[FLTeamEntryTeam]


class FLPatchSchiedsrichterResponse(BaseReadModel):
    # The referee's version after the save, which the editor's next save sends.
    version: CustomVersion
    # Null unless the save moved an unconfirmed referee's address, which retires the link posted to
    # the mailbox nobody reads.
    confirmation: FLSchiedsrichterMint | None = None


class FLSchiedsrichterSweepResponse(BaseReadModel):
    """One pass of the unconfirmed entries' clock: the entries it erased and the ones it passed over, which stay due."""

    erased: int
    failed: int


class FLSchiedsrichterReactivateResponse(BaseReadModel):
    # Null unless the press brought back a referee who has not answered and holds an address a link
    # can go to, which owes them a fresh link.
    confirmation: FLSchiedsrichterMint | None


class FLPostSchiedsrichterResponse(BaseReadModel):
    """The link the create owed the referee, which every create owes."""

    confirmation: FLSchiedsrichterMint


class FLPostClubSchiedsrichterPayload(BasePayload):
    """A club's entry of its own referee: the address alone, the club being the seat's own and the fee the league's to set."""

    email: CustomEmail


class FLPostClubSchiedsrichterResponse(BaseReadModel):
    """What a club's entry did: a new referee entered, or the link of its own unanswered one sent again."""

    # True where the address belonged to an unanswered referee tied to the club already, whose link the press sends again;
    # said the same way where the mailbox's bound mails nothing, so the answer tells nobody what that mailbox holds.
    sent_again: bool


class FLSchiedsrichterConfirmationViewValid(BaseReadModel):
    """A standing link: the question's day and the age bounds its answer is judged by."""

    state: Literal["valid"]
    minimum_age: int
    # Served, so the page bounds the birthdate by the limits the write judges, never a copy.
    maximum_age: int = Field(gt=0)
    deadline: CustomDateString
    # The name of the club whose contact person entered the referee, which the page opens on; null for the league's entry.
    team: str | None


class FLSchiedsrichterConfirmationViewConfirmed(BaseReadModel):
    """A link opened again after its consent."""

    state: Literal["confirmed"]
    # The day of the person's own answer, so the page says when. A leaked token learns from it nothing past the state it
    # already shows: the person's own day, never who they are.
    answered_at: CustomDateString


# One member per state, each with exactly the fields its page reads, and nothing that says who the person is: the link
# went to an address an administrator typed and nobody has confirmed, which behind a typo is a stranger's.
FLSchiedsrichterConfirmationViewResponse = Annotated[
    FLSchiedsrichterConfirmationViewValid | FLSchiedsrichterConfirmationViewConfirmed | FLConfirmationViewExpired,
    Field(discriminator="state"),
]


class FLSchiedsrichterConfirmationPayload(BasePayload):
    token: CustomToken
    # The referee's own name and number, which nobody else typed: the entry holds only the address before this answer.
    first_name: CustomKontaktName
    last_name: CustomKontaktName
    phone: str = Field(pattern=PHONE_REGEX)
    birth_date: CustomDateString
    scope: FLEinwilligungScope
    # Required rather than defaulted: a page that omitted it would store the model's answer in place
    # of the person's, and an off switch is an answer.
    media: bool
    # The wordings the page showed beside the two choices.
    text_versions: FLSchiedsrichterTextVersions


class FLSchiedsrichterSingleResponse(BaseReadModel):
    schiedsrichter: FLSchiedsrichterAdmin
    # What became of the last confirmation mail the referee was owed; null where none was.
    delivery: FLOutboxStatus | None
    # The fixtures still to be played that book the referee, by season and number, the ones the retirement refuses for.
    bookings: list[FLSpielJoinedAdmin]
    # What the editor's „Team“ picker offers: every club still in the league, and the referee's own retired one, in name
    # order.
    teams: list[FLTeamEntryTeam]


class FLSchiedsrichterSelfPerson(BaseReadModel):
    """One referee record's stored data as its own person reads it: contact details, never the link's bookkeeping."""

    schiedsrichter_id: CustomObjectId
    # The two names joined: a record served here is confirmed, so it holds both.
    name: CustomNonEmptyString
    team_id: CustomObjectId | None
    # Their licence's last day as the league saw it, and never who looked.
    schein_expires_on: CustomOptionalDateString
    kontakt: FLKontakt
    birth_date: CustomOptionalDateString = None


class FLSchiedsrichterSpiel(FLTeamPageSpiel):
    """One fixture booked to the signed-in referee, as their one list shows it.

    The fixture as the public reads serve it, with its matchday, the booking they were asked about and the report they owe.
    """

    # The newest row asking them to confirm the fixture, which an answer names; null where none asks them.
    spielbestaetigung_id: CustomObjectId | None
    # Null exactly where `spielbestaetigung_id` is.
    state: FLSpielbestaetigungSchiedsrichterState | None
    # Whether they still referee it: false once a club's exit ends it unplayed, and nothing is then answered or reported.
    officiates: bool
    # Whether the fixture has been played: from its kick-off, or from its day where it holds no time. Judged here, by the
    # rule that closes the booking, so a page offers no answer the booking no longer takes.
    past: bool
    # When its report was first sent, whoever wrote it; null where none stands.
    submitted_at: datetime | None
    # Whether the referee writes its report now: booked to them still, played, neither called off nor struck out, its
    # season running. A no-show's included, which nobody owes.
    reportable: bool
    # Whether the referee owes its report now, which the list marks as work open on the fixture.
    bericht_owed: bool


class FLSchiedsrichterSpieleResponse(BaseReadModel):
    """A referee's fixtures of one season, in the order the draw numbered them."""

    saison_id: str
    spiele: list[FLSchiedsrichterSpiel]
