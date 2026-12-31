from typing import Any

import pytest
from bson import ObjectId

from app.api.invitations.services import (
    InvitationRecipient,
    confirmed_recipients,
    owed_invitation_mails,
    plan_invitation_mail,
)
from app.api.outbox.schemas import FLInvitationData
from tests.documents import kontakte_document, kontaktperson_document

CONFIRMED_ON = "2026-03-20"


def kontaktperson(first_name: str, email: str, *, confirmed_at: str | None) -> dict[str, Any]:
    """One seat as the junction stores it, where `confirmed_at` is the whole of what a recipient has to clear."""

    return kontaktperson_document(first_name, confirmed_at=confirmed_at, email=email, phone="+49 69 90009123")


INVITATION: dict[str, Any] = {"saison_id": "2026", "revoked_at": None}


class TestWhoALinkIsMailedTo:
    def test_an_unconfirmed_first_seat_leaves_the_next_one_addressed(self):
        """The seats are read in turn, so stopping at the Trainer would keep the link from a person who confirmed."""

        block = kontakte_document(
            trainer=kontaktperson("Bramblewick", "bramblewick@example.com", confirmed_at=None),
            ansprechperson=kontaktperson("Quillhilde", "quillhilde@example.com", confirmed_at=CONFIRMED_ON),
        )

        assert [(entry.seat, entry.email) for entry in confirmed_recipients(kontakte=block)] == [("ansprechperson", "quillhilde@example.com")]

    def test_a_repeated_address_leaves_the_seat_after_it_addressed(self):
        """One person on two seats is one message, addressed as the seat they hold first."""

        block = kontakte_document(
            trainer=kontaktperson("Bramblewick", "bramblewick@example.com", confirmed_at=CONFIRMED_ON),
            ansprechperson=kontaktperson("Bramblewick", "bramblewick@example.com", confirmed_at=CONFIRMED_ON),
            stellvertretung=kontaktperson("Quillhilde", "quillhilde@example.com", confirmed_at=CONFIRMED_ON),
        )

        assert [(entry.seat, entry.email) for entry in confirmed_recipients(kontakte=block)] == [
            ("ansprechperson", "bramblewick@example.com"),
            ("stellvertretung", "quillhilde@example.com"),
        ]


def test_a_sent_link_reads_as_sent_once_its_seats_stand_empty():
    """The press mails a sent link never again, so the row names no address to repair over it."""

    plan = plan_invitation_mail(austritt=None, kontakte=None, invitation_raw={**INVITATION, "sent_at": CONFIRMED_ON})

    assert plan.skipped == "already_sent"


@pytest.mark.parametrize(("today", "named"), [("2026-04-30", "2026-04-30"), ("2026-05-01", None)])
def test_the_mail_names_the_windows_last_day_until_it_has_passed(today: str, named: str | None):
    """The link takes a Nachnominierung past that day, so a mail still naming it would say the registration is over."""

    [mail] = owed_invitation_mails(
        invitation_id=ObjectId(),
        token="Token",
        team_id=ObjectId(),
        team_name="Adler",
        saison_id="2026",
        recipients=[InvitationRecipient(seat="trainer", email="trainer@example.com")],
        occasion="dispatch",
        replaces_mailed_link=False,
        registrierung={"open": True, "end": "2026-04-30"},
        today=today,
    )

    assert isinstance(mail.data, FLInvitationData)
    assert mail.data.registrierung_ends_on == named
