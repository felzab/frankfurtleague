from typing import Any

from app.api.invitations.services import (
    confirmed_recipients,
    plan_invitation_mail,
)
from tests.documents import kontaktperson_document

CONFIRMED_ON = "2026-03-20"


def kontaktperson(first_name: str, email: str, *, confirmed_at: str | None) -> dict[str, Any]:
    """One seat as the junction stores it, where `confirmed_at` is the whole of what a recipient has to clear."""

    return kontaktperson_document(first_name, confirmed_at=confirmed_at, email=email, phone="+49 69 90009123")


def kontakte(*, trainer: Any = None, ansprechperson: Any = None, stellvertretung: Any = None) -> dict[str, Any]:
    return {
        "trainer": trainer,
        "ansprechperson": ansprechperson,
        "stellvertretung": stellvertretung,
        "trainer_is_also": None,
    }


INVITATION: dict[str, Any] = {"saison_id": "2026", "revoked_at": None}


class TestWhoALinkIsMailedTo:
    def test_an_unconfirmed_first_seat_leaves_the_next_one_addressed(self):
        """The seats are read in turn, so stopping at the Trainer would keep the link from a person who confirmed."""

        block = kontakte(
            trainer=kontaktperson("Bramblewick", "bramblewick@example.com", confirmed_at=None),
            ansprechperson=kontaktperson("Quillhilde", "quillhilde@example.com", confirmed_at=CONFIRMED_ON),
        )

        assert [(entry.seat, entry.email) for entry in confirmed_recipients(kontakte=block)] == [("ansprechperson", "quillhilde@example.com")]

    def test_a_repeated_address_leaves_the_seat_after_it_addressed(self):
        """One person on two seats is one message, addressed as the seat they hold first."""

        block = kontakte(
            trainer=kontaktperson("Bramblewick", "bramblewick@example.com", confirmed_at=CONFIRMED_ON),
            ansprechperson=kontaktperson("Bramblewick", "bramblewick@example.com", confirmed_at=CONFIRMED_ON),
            stellvertretung=kontaktperson("Quillhilde", "quillhilde@example.com", confirmed_at=CONFIRMED_ON),
        )

        assert [(entry.seat, entry.email) for entry in confirmed_recipients(kontakte=block)] == [
            ("trainer", "bramblewick@example.com"),
            ("stellvertretung", "quillhilde@example.com"),
        ]


def test_a_sent_link_reads_as_sent_once_the_retention_cleared_its_seats():
    """The press mails a sent link never again, so the row names no address to repair over it."""

    plan = plan_invitation_mail(austritt=None, kontakte=None, invitation_raw={**INVITATION, "sent_at": CONFIRMED_ON})

    assert plan.skipped == "already_sent"
