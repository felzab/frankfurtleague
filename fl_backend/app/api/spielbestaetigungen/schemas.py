from typing import Annotated, Final, Literal

from pydantic import BaseModel, BeforeValidator, Field, StringConstraints, ValidationInfo, field_validator

from app.api.spiele.schemas import FLSpielbestaetigungParty, FLSpielortFieldPublic
from app.core.crud import Anchored
from app.core.exceptions import rule_refusal
from app.shared.schemas.custom import (
    PARAGRAPH_PATTERN,
    CustomDateString,
    CustomNonEmptyString,
    CustomObjectId,
    CustomOptionalDateString,
    CustomTimeString,
    parse_empty_string_to_none,
)
from app.shared.schemas.literals import FLKontaktSeat
from app.shared.schemas.responses import BasePayload, BaseReadModel

type FLSpielbestaetigungAnswerKind = Literal["agreed", "declined"]

# Why a row stopped applying. `discarded` closes an open decline carrying a proposal alone: the decline stands
# as the record, and what is discarded is the administrator's obligation to act on its proposal.
type FLSpielbestaetigungClosedReason = Literal[
    "ansetzung_changed",
    "austritt",
    "spiel_decided",
    "cancelled",
    "schiedsrichter_switched",
    # A referee's own decline, closed in its write: the row reads as that decline, and a re-booking is asked afresh.
    "schiedsrichter_declined",
    "discarded",
    "spiel_past",
]

# What a row reads as, the first state matching winning: `vorschlag` where the other club's decline proposes another
# date, `cancelled` where the fixture was called off, whatever was answered.
type FLSpielbestaetigungState = Literal["valid", "vorschlag", "agreed", "declined", "expired", "invalid", "cancelled"]


# A sentence read on a card.
SPIELBESTAETIGUNG_REASON_MAX_LENGTH: Final = 500


# A paragraph, its line breaks kept, since it is written in a text area and every place showing it keeps them.
CustomSpielbestaetigungReason = Annotated[
    str, StringConstraints(min_length=1, max_length=SPIELBESTAETIGUNG_REASON_MAX_LENGTH, pattern=PARAGRAPH_PATTERN)
]


class FLSpielbestaetigungAnsetzung(BaseModel):
    """The Ansetzung a row answers about, as the fixture held it at the mint: compared value by value with the fixture's."""

    date: CustomDateString
    time: CustomTimeString
    spielort_id: CustomObjectId | None
    team1_id: CustomObjectId
    team2_id: CustomObjectId


class FLSpielbestaetigungAppointment(BaseModel):
    """A date and time without a ground: a team's proposal, and the slot a row asked about, one a moved fixture left among them."""

    date: CustomDateString
    time: CustomTimeString


class FLSpielbestaetigungByKontakt(BaseModel):
    """The seat its holder answered from, never the person: of two seats one person holds, the first that signs for the team is recorded."""

    kind: Literal["kontakt"]
    seat: FLKontaktSeat


class FLSpielbestaetigungByAdmin(BaseModel):
    """An administrator's act, naming nobody: the record keeps how a thing was settled, not who typed it."""

    kind: Literal["admin"]


class FLSpielbestaetigungBySchiedsrichter(BaseModel):
    kind: Literal["schiedsrichter"]


# A `type` statement, so the document publishes who answered as one component the three answers reference.
type FLSpielbestaetigungBy = Annotated[
    FLSpielbestaetigungByKontakt | FLSpielbestaetigungByAdmin | FLSpielbestaetigungBySchiedsrichter,
    Field(discriminator="kind"),
]


class FLSpielbestaetigungAnswer(BaseModel):
    """Written once, while the row is open: a second press finds the row answered and changes nothing."""

    kind: FLSpielbestaetigungAnswerKind
    at: CustomDateString
    by: FLSpielbestaetigungBy
    vorschlag: FLSpielbestaetigungAppointment | None
    # Its ceiling and its pattern are the payload's: the read keeps the floor alone, so no stored reason fails a read.
    reason: CustomNonEmptyString | None


class FLSpielbestaetigungClosedRecord(BaseModel):
    reason: FLSpielbestaetigungClosedReason
    # True on a discard the pass closed again, `reason` naming that end; ended for neither a move nor a call-off, the row
    # reads as the counted agreement where `matched` holds, and as `reason` reads otherwise.
    discarded: bool = Field(default=False)
    # Whether the row answered its fixture as the closing pass read it, so a correction since re-judges nothing; null
    # where no such close wrote it, the row then judged against the fixture as it stands.
    matched: bool | None = None


class FLSpielbestaetigungTold(BaseModel):
    """The fixture as the last mail told it to the party, which the pass compares with the fixture as it stands."""

    ansetzung: FLSpielbestaetigungAnsetzung
    # Why that mail said the match is off for the party, or its new slot open; null where the party expects it at `ansetzung`.
    off: Literal["cancelled", "ansetzung_changed", "schiedsrichter_switched", "austritt"] | None
    # A club's share as last stated, in euros; null for a referee, and until the fixture holds a ground and a referee.
    share: float | None


class FLSpielbestaetigungRecord(Anchored):
    """One confirmation as `spielbestaetigungen` stores it.

    The close reaches an answered row too, so an agreement a move overtook records why it stopped applying.
    """

    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    saison_id: str
    spiel_id: CustomObjectId
    party: FLSpielbestaetigungParty
    ansetzung: FLSpielbestaetigungAnsetzung
    # Stored rather than derived from the fixture's date: raising the bound moves no request already sent.
    deadline: CustomDateString
    # Null from the mint until it owes the party a mail, so a row nobody could be asked on reads as never asked.
    asked_at: CustomOptionalDateString
    # The day the one reminder went, null until it does.
    reminded_at: CustomOptionalDateString
    answer: FLSpielbestaetigungAnswer | None
    closed: FLSpielbestaetigungClosedRecord | None
    # Read off a party's newest row alone, each new row carrying it on; null where no mail ever named the fixture to them.
    told: FLSpielbestaetigungTold | None = None


class FLSpielbestaetigungEnterPayload(BasePayload):
    """The administrator's Zusage for a party that answered elsewhere, and how it was given.

    No way to choose: the one press records a Zusage, and a decline without a proposal would sit in no queue.
    """

    # Required: the row is the league's record of how a date was agreed, and the reason is the part no field holds.
    reason: CustomSpielbestaetigungReason


class FLSpielbestaetigungViewAnsetzung(BaseModel):
    """The clubs, the day, the hour and the ground a page or a message states, the fixture's as it stands."""

    team1_name: str
    team2_name: str
    date: CustomDateString
    time: CustomTimeString
    spielort: FLSpielortFieldPublic | None


class FLSpielbestaetigungVorschlagPayload(FLSpielbestaetigungAppointment, BasePayload):
    pass


def _an_acceptance_gives_no_reason(reason: str | None, info: ValidationInfo) -> str | None:
    """`acceptance_with_reason` on the reason's box, which a club's and a referee's answer both carry."""

    if info.data.get("answer") == "agreed" and reason is not None:
        raise rule_refusal("acceptance_with_reason", "an acceptance carries no reason")

    return reason


# A team's open or answered row as its own pages read it, `expired` unanswered past its deadline; a row closed since reads
# as none of them, since nothing then asks the team.
type FLSpielbestaetigungTeamState = Literal["valid", "vorschlag", "expired", "agreed", "declined"]


class FLSpielbestaetigungTeamAnswerPayload(BasePayload):
    """One club's answer about one Ansetzung, from whichever of its two signatory seats presses first."""

    answer: FLSpielbestaetigungAnswerKind
    # Both required as keys and null where unused: an omitted key would read as a client that forgot it.
    vorschlag: FLSpielbestaetigungVorschlagPayload | None
    reason: Annotated[CustomSpielbestaetigungReason | None, BeforeValidator(parse_empty_string_to_none)]

    # Field validators on the boxes their rules name, since a model validator's refusal sits at the body no box answers;
    # `answer`, declared first, is validated first, so where it failed it is absent and its own refusal is answered.
    @field_validator("vorschlag")
    @classmethod
    def a_decline_proposes_and_an_acceptance_does_not(
        cls, vorschlag: FLSpielbestaetigungVorschlagPayload | None, info: ValidationInfo
    ) -> FLSpielbestaetigungVorschlagPayload | None:
        answer = info.data.get("answer")
        if answer == "declined" and vorschlag is None:
            raise rule_refusal("decline_without_proposal", "a decline proposes another date")
        if answer == "agreed" and vorschlag is not None:
            raise rule_refusal("acceptance_with_proposal", "an acceptance carries no proposal")

        return vorschlag

    @field_validator("reason")
    @classmethod
    def an_acceptance_gives_no_reason(cls, reason: str | None, info: ValidationInfo) -> str | None:
        return _an_acceptance_gives_no_reason(reason, info)


# A referee's row as their own list reads it: never `vorschlag`, since a referee proposes no date, and bound by no
# deadline, since a referee answers until the kick-off.
type FLSpielbestaetigungSchiedsrichterState = Literal["valid", "agreed", "declined", "expired", "invalid", "cancelled"]


class FLSpielbestaetigungSchiedsrichterAnswerPayload(BasePayload):
    """A referee's answer about one row naming them: a decline gives a reason, which the administrator reads."""

    answer: FLSpielbestaetigungAnswerKind
    # Required as a key and null where unused: an omitted key would read as a client that forgot it.
    reason: Annotated[CustomSpielbestaetigungReason | None, BeforeValidator(parse_empty_string_to_none)]

    # On the reason's box rather than the body, which no box answers.
    @field_validator("reason")
    @classmethod
    def a_decline_gives_a_reason_and_an_acceptance_none(cls, reason: str | None, info: ValidationInfo) -> str | None:
        if info.data.get("answer") == "declined" and reason is None:
            raise rule_refusal("decline_without_reason", "a decline names its reason")

        return _an_acceptance_gives_no_reason(reason, info)


class FLSpielbestaetigungSweepResponse(BaseReadModel):
    """A pass over the running seasons, counted: what it closed, the rows it asked or reminded, and the mails it owed the Postausgang."""

    closed: int
    asked: int
    reminded: int
    # Every mail this pass owed, requests, reminders, Einteilungen and notices alike, one per recipient.
    mails: int
    failed: int
