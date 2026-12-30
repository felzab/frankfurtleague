from typing import Literal

from pydantic import BaseModel

from app.shared.einwilligung_evidence import CHOICES, FLEinwilligungChoice
from app.shared.schemas.responses import BasePayload, BaseReadModel

# Each kind's current wording, one label for the whole form its person saw and the only one a press may name, so a press
# from a page loaded before a rewording is refused, a withdrawal's as well.
type FLSpielerTextVersion = Literal["2027-01-spieler-1"]
type FLSchiedsrichterTextVersion = Literal["2027-01-schiedsrichter-1"]
type FLSeatTextVersion = Literal["2027-01-kontakt-1"]

# Every label any record cites: the frontend's `EINWILLIGUNG_WORDINGS` keys their words by it, checked against it through
# the published contract.
type FLEinwilligungTextVersion = (
    FLSpielerTextVersion
    | FLSchiedsrichterTextVersion
    | FLSeatTextVersion
    # Shown before 2027, one label per choice: no press names one.
    | Literal["2026-12-whatsapp-2", "2026-11-media-1", "2026-12-name-2", "2026-11-name-kader-1"]
)


class FLPersonChoices(BaseModel):
    """What a pupil lets the league publish, and where: four answers, each given and withdrawn alone."""

    website_name: bool
    website_media: bool
    instagram_name: bool
    instagram_media: bool


class FLSchiedsrichterChoices(FLPersonChoices):
    """A referee's five answers: a pupil's four, and WhatsApp, on which the league reaches a referee on a match's day."""

    whatsapp: bool


class FLSeatChoices(BaseModel):
    """A contact seat's three answers; the seat itself is held on Art. 6(1)(f) and asks none for the name."""

    whatsapp: bool
    website_media: bool
    instagram_media: bool


class FLEinwilligungReceipt(BaseModel):
    """When a person set one consent choice, and under which wording."""

    # An instant in UTC, where the block carries a day: two acts on one day are ordered by it.
    at: str
    # The words the person was shown.
    text_version: FLEinwilligungTextVersion


class FLEinwilligungEvidence(FLEinwilligungReceipt, BaseReadModel):
    """The evidence one consent choice keeps: the act that set its value, and on a withdrawal the grant it ended."""

    given_before: FLEinwilligungReceipt | None = None


class FLEinwilligungMailWithdrawal(BaseReadModel):
    """The evidence of a withdrawal an administrator entered from the person's mail, and the grant it ended, with no label of the league's."""

    at: str
    via: Literal["mail"]
    given_before: FLEinwilligungReceipt | None


class FLEinwilligungEvidenceSet(BaseReadModel):
    """Each choice's evidence, null until its person sets it: a record no person has answered carries none."""

    # Told apart by their required keys, `text_version` and `via`, which neither shape holds of the other.
    website_name: FLEinwilligungEvidence | FLEinwilligungMailWithdrawal | None = None
    website_media: FLEinwilligungEvidence | FLEinwilligungMailWithdrawal | None = None
    instagram_name: FLEinwilligungEvidence | FLEinwilligungMailWithdrawal | None = None
    instagram_media: FLEinwilligungEvidence | FLEinwilligungMailWithdrawal | None = None
    whatsapp: FLEinwilligungEvidence | FLEinwilligungMailWithdrawal | None = None


class _PressPayload(BasePayload):
    """A press on a person's own consents: the choices they moved, null for every other, and what their page showed.

    A page showing anything but what is stored is refused, since a box left alone on it says nothing: it may show a
    withdrawn consent still ticked, or one given, whose answer was lost, as never given.
    """

    # The choices the page showed as given.
    shown: list[FLEinwilligungChoice]


class _PersonPressPayload(_PressPayload):
    website_name: bool | None
    website_media: bool | None
    instagram_name: bool | None
    instagram_media: bool | None


class FLSpielerEinwilligungPayload(_PersonPressPayload):
    """A pupil's press on their own record, or on their registration's."""

    text_version: FLSpielerTextVersion


class FLSchiedsrichterEinwilligungPayload(_PersonPressPayload):
    """A referee's press on their own record."""

    whatsapp: bool | None
    text_version: FLSchiedsrichterTextVersion


class FLSeatEinwilligungPayload(_PressPayload):
    """A seat holder's press for every seat they hold on one row."""

    whatsapp: bool | None
    website_media: bool | None
    instagram_media: bool | None
    text_version: FLSeatTextVersion


def chosen_in(answer: BaseModel) -> dict[FLEinwilligungChoice, bool]:
    """The choices an answer or a press carries, by name: every one on a confirmation, the moved ones alone on a press."""

    return {choice: value for choice in CHOICES if isinstance(value := getattr(answer, choice, None), bool)}
