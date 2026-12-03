from typing import Any

import pytest
from bson import ObjectId

from app.api.bewerbungen.services import compose_einwilligung, find_seat_contact_refusal
from app.api.outbox.schemas import FLOutboxStatus
from app.api.teams.services import (
    compose_kontakte_origin,
    compose_seat_block,
    kontakt_row_of,
    links_owed,
    with_link_state,
)
from app.core.codes import Code
from app.shared.schemas.literals import FLKontaktSeat
from tests.documents import kontaktperson_document

AUSTRITT: dict[str, Any] = {"type": "rueckzug", "reason": "Keine Mannschaft mehr", "date": "2026-04-01"}

CONFIRMED_ON = "2026-03-15"
TODAY = "2026-04-01"

# On no payload: each person types their own on their confirmation page, so a seat only ever holds a
# date the server carried over from the row.
BIRTH_DATE = "1990-05-17"


# One number per person: two different people sharing one is a payload the save refuses.
PHONE: dict[str, str] = {
    "Ida": "+4917604069001",
    "Jonas": "+4917604069002",
    "Klara": "+4917604069003",
    "Lea": "+4917604069004",
    "Mika": "+4917604069005",
    "Nils": "+4917604069006",
    "Bert": "+4917604069008",
}


def person(first_name: str, *, email: str | None = None) -> dict[str, Any]:
    """One person as `compose_seat_block` hands them on: what the editor sends, under the record the write bears."""

    return {
        "first_name": first_name,
        "last_name": "Musterfrau",
        "email": email or f"{first_name.lower()}@example.com",
        "phone": PHONE[first_name],
        "einwilligung": compose_einwilligung(today=TODAY),
    }


def stored_person(first_name: str, *, email: str | None = None, confirmed_at: str | None = None) -> dict[str, Any]:
    """The same person as a row HOLDS them, provenance and birthdate included, the league having seated them."""

    sent = person(first_name, email=email)

    return kontaktperson_document(
        first_name,
        confirmed_at=confirmed_at,
        einwilligung={"date": "2026-03-01"},
        last_name=sent["last_name"],
        email=sent["email"],
        phone=sent["phone"],
        birth_date=BIRTH_DATE,
    )


def born(sent: dict[str, Any]) -> dict[str, Any]:
    """The record a person newly seated holds: theirs alone.

    Spelled out here rather than composed by the helper, so a composer drifting from it fails.
    """

    return {"scope": "kontakt_data", "date": TODAY, "confirmed_at": None, "media": False}


def as_stored(kontakte: dict[str, Any]) -> dict[str, Any]:
    """What the block's write stores from a payload whose seats no row already holds: every seat born afresh."""

    return {
        seat: ({**value, "birth_date": None, "einwilligung": born(value)} if isinstance(value, dict) else value)
        for seat, value in kontakte.items()
    }


# Three seats as the league seated them, nobody having answered.
SEEDED_KONTAKTE: dict[str, Any] = {
    "trainer": stored_person("Ida"),
    "ansprechperson": stored_person("Jonas"),
    "stellvertretung": stored_person("Klara"),
    "trainer_is_also": None,
}

# The Trainer holding the Ansprechperson's seat too, so the two blocks are one person's.
NEW_KONTAKTE: dict[str, Any] = {
    "trainer": person("Lea"),
    "ansprechperson": person("Lea"),
    "stellvertretung": person("Nils"),
    "trainer_is_also": "ansprechperson",
}

# One seat its person confirmed, beside two nobody has.
PARTLY_CONFIRMED: dict[str, Any] = {
    "trainer": stored_person("Ida", confirmed_at=CONFIRMED_ON),
    "ansprechperson": stored_person("Jonas"),
    "stellvertretung": stored_person("Klara"),
    "trainer_is_also": None,
}

# The seeded block as the EDITOR sends it back: the same three people with the provenance stripped.
RESAVED_AS_RENDERED: dict[str, Any] = {
    "trainer": person("Ida"),
    "ansprechperson": person("Jonas"),
    "stellvertretung": person("Klara"),
    "trainer_is_also": None,
}


class TestTheCompositionDecidesFromItsArguments:
    """The pure half, so every branch is pinned without a container."""

    @pytest.mark.parametrize("stored", [pytest.param(None, id="a row with no block"), pytest.param({}, id="an empty block")])
    def test_a_row_holding_no_block_yields_every_seat_unconfirmed(self, stored: Any):
        assert compose_kontakte_origin(kontakte=NEW_KONTAKTE, stored=stored) == as_stored(NEW_KONTAKTE)

    def test_the_address_is_matched_case_insensitively(self):
        """On the sign-in fold, which the erasure shares: a mailbox is one address however its local part is capitalised."""

        recased = {**PARTLY_CONFIRMED, "trainer": person("Ida", email="IDA@Example.com")}
        composed = compose_kontakte_origin(kontakte=recased, stored=PARTLY_CONFIRMED)

        assert composed["trainer"]["einwilligung"]["confirmed_at"] == CONFIRMED_ON
        assert composed["trainer"]["birth_date"] == BIRTH_DATE


class TestTheRowALinkIsMintedOn:
    def test_a_team_that_left_a_season_that_has_ended_reads_as_the_seasons_end(self):
        """The season's end is what the mail and the page name: no team is still in a season that is over."""

        assert kontakt_row_of(saison_status="past", austritt=AUSTRITT) == "saison_past"


# A row's block as the seat write reads it, and the same row with the Trainer holding the Ansprechperson's seat too.
SEAT_BLOCK: dict[str, Any] = {
    "trainer": stored_person("Ida"),
    "ansprechperson": stored_person("Jonas"),
    "stellvertretung": None,
    "trainer_is_also": None,
}
PAIRED_BLOCK: dict[str, Any] = {**SEAT_BLOCK, "ansprechperson": stored_person("Ida"), "trainer_is_also": "ansprechperson"}


def seat_sent(first_name: str, **fields: Any) -> dict[str, Any]:
    """What the seat dialog sends: the four boxes, and `trainer_is_also` only where a case names it."""

    return {**{field: value for field, value in person(first_name).items() if field != "einwilligung"}, **fields}


class TestTheSeatWriteDecidesFromItsArguments:
    """`compose_seat_block`, `find_seat_contact_refusal` and `links_owed` as `put_kontakt_seat` calls them, without a container."""

    def test_the_trainers_write_sending_null_ends_the_claim_and_the_other_seat_keeps_its_person(self):
        kontakte, seats = compose_seat_block(stored=PAIRED_BLOCK, seat="trainer", sent=seat_sent("Lea", trainer_is_also=None), today=TODAY)

        assert (kontakte["trainer_is_also"], seats) == (None, ("trainer",))
        assert (kontakte["trainer"]["first_name"], kontakte["ansprechperson"]["first_name"]) == ("Lea", "Ida")

    def test_a_claim_sent_on_another_seat_moves_nothing(self):
        kontakte, _ = compose_seat_block(stored=PAIRED_BLOCK, seat="stellvertretung", sent=seat_sent("Lea", trainer_is_also=None), today=TODAY)

        assert kontakte["trainer_is_also"] == "ansprechperson"

    def test_a_claim_taken_up_seats_the_trainer_in_the_seat_it_names_under_one_link(self):
        proposed, seats = compose_seat_block(
            stored=SEAT_BLOCK, seat="trainer", sent=seat_sent("Ida", trainer_is_also="ansprechperson"), today=TODAY
        )
        kontakte = compose_kontakte_origin(kontakte=proposed, stored=SEAT_BLOCK)

        assert (seats, kontakte["ansprechperson"]["first_name"]) == (("trainer", "ansprechperson"), "Ida")
        assert [kontakte[owed[0]]["email"] for owed in links_owed(kontakte=kontakte, stored=SEAT_BLOCK)] == ["ida@example.com"]

    @pytest.mark.parametrize("seat", ["trainer", "ansprechperson"])
    def test_a_write_on_either_seat_of_a_pair_writes_both_under_one_link(self, seat: FLKontaktSeat):
        """One seat written alone would leave the pair naming two people, each holding the other's link."""

        proposed, seats = compose_seat_block(stored=PAIRED_BLOCK, seat=seat, sent=seat_sent("Lea"), today=TODAY)
        kontakte = compose_kontakte_origin(kontakte=proposed, stored=PAIRED_BLOCK)

        assert sorted(seats) == ["ansprechperson", "trainer"]
        assert (kontakte["trainer"]["first_name"], kontakte["ansprechperson"]["first_name"]) == ("Lea", "Lea")
        assert kontakte["trainer_is_also"] == "ansprechperson"
        assert [sorted(owed) for owed in links_owed(kontakte=kontakte, stored=PAIRED_BLOCK)] == [["ansprechperson", "trainer"]]

    def test_a_number_another_seats_person_holds_in_another_spelling_is_refused_on_its_box(self):
        """The block's rule, which no payload can judge: the other seats are stored, not sent."""

        sent = seat_sent("Lea", phone="0176 04069002")
        kontakte, seats = compose_seat_block(stored=SEAT_BLOCK, seat="trainer", sent=sent, today=TODAY)
        refusal = find_seat_contact_refusal(kontakte=kontakte, seats=seats, email=sent["email"], phone=sent["phone"])

        assert [(fault.code, fault.path) for fault in refusal] == [(Code.KONTAKT_PHONE_TAKEN, ("phone",))]

    def test_an_address_and_a_number_another_seats_person_holds_are_both_refused_at_once(self):
        """Asked one after the other, the number's fault waits for a press the address's already asked for."""

        sent = seat_sent("Lea", email="JONAS@example.com", phone="0176 04069002")
        kontakte, seats = compose_seat_block(stored=SEAT_BLOCK, seat="trainer", sent=sent, today=TODAY)
        refusal = find_seat_contact_refusal(kontakte=kontakte, seats=seats, email=sent["email"], phone=sent["phone"])

        assert [(fault.code, fault.path) for fault in refusal] == [
            (Code.KONTAKT_EMAIL_TAKEN, ("email",)),
            (Code.KONTAKT_PHONE_TAKEN, ("phone",)),
        ]


class TestTheDateRidesWithThePerson:
    """The payload names no birthdate, so a save can only carry the row's own forward."""

    def test_the_stored_date_is_carried_forward_for_the_same_person(self):
        composed = compose_kontakte_origin(kontakte=RESAVED_AS_RENDERED, stored=SEEDED_KONTAKTE)

        # The floor under the claim below: a date standing beside a stamp would prove a confirmation
        # survived rather than the identity match that carries the date.
        assert composed["trainer"]["einwilligung"]["confirmed_at"] is None, "the seed is confirmed, so this case proves nothing"
        assert [composed[seat]["birth_date"] for seat in ("trainer", "ansprechperson", "stellvertretung")] == [BIRTH_DATE] * 3

    def test_a_seat_handed_to_another_address_holds_no_date(self):
        handed = {**RESAVED_AS_RENDERED, "trainer": person("Ida", email="another.ida@example.com")}
        composed = compose_kontakte_origin(kontakte=handed, stored=SEEDED_KONTAKTE)

        assert composed["trainer"]["birth_date"] is None
        # And the record: the confirmation is what one mailbox's owner clicked, and a new address has clicked nothing.
        assert composed["trainer"]["einwilligung"] == born(handed["trainer"])

    @pytest.mark.parametrize(
        "renamed",
        [
            pytest.param({"first_name": "Bert"}, id="a first name"),
            pytest.param({"last_name": "Neu"}, id="a surname"),
            pytest.param({"first_name": "Ida-Marie"}, id="a first name a typo could explain"),
        ],
    )
    def test_a_seat_whose_name_changed_at_its_own_address_holds_no_date(self, renamed: dict[str, str]):
        """The role mailbox handed on. The third case is the accepted false positive: a correction costs the same as a handover."""

        handed = {**RESAVED_AS_RENDERED, "trainer": {**RESAVED_AS_RENDERED["trainer"], **renamed}}
        composed = compose_kontakte_origin(kontakte=handed, stored=SEEDED_KONTAKTE)

        assert composed["trainer"]["birth_date"] is None
        # And the record, the address alone being unable to tell a handover from an edit.
        assert composed["trainer"]["einwilligung"] == born(handed["trainer"])

    @pytest.mark.parametrize(
        ("held", "sent"),
        [
            pytest.param({}, {"first_name": "IDA"}, id="the case, which a payload does carry"),
            pytest.param({"last_name": " Musterfrau "}, {}, id="padding, which only a stored row carries"),
            pytest.param({"last_name": "Muster  frau"}, {"last_name": "Muster frau"}, id="a doubled inner space"),
            # Built from code points: the decomposed umlaut renders exactly as the composed one.
            pytest.param({"last_name": f"Mu{chr(0x308)}ller"}, {"last_name": f"M{chr(0xFC)}ller"}, id="an umlaut stored decomposed"),
        ],
    )
    def test_a_name_respelled_and_not_changed_keeps_the_date(self, held: dict[str, str], sent: dict[str, str]):
        """The fold's whole purpose: none of these is another person, and each would otherwise cost one a fresh confirmation."""

        stored = {**SEEDED_KONTAKTE, "trainer": {**SEEDED_KONTAKTE["trainer"], **held}}
        respelt = {**RESAVED_AS_RENDERED, "trainer": {**RESAVED_AS_RENDERED["trainer"], **sent}}
        composed = compose_kontakte_origin(kontakte=respelt, stored=stored)

        assert composed["trainer"]["birth_date"] == BIRTH_DATE

    def test_a_sharp_s_surname_and_its_ss_spelling_are_two_people(self):
        """„Weiß“ and „Weiss“ are two families, which `casefold` would make one person holding the other's date."""

        stored = {**SEEDED_KONTAKTE, "trainer": {**SEEDED_KONTAKTE["trainer"], "last_name": "Weiß"}}
        respelt = {**RESAVED_AS_RENDERED, "trainer": {**RESAVED_AS_RENDERED["trainer"], "last_name": "Weiss"}}
        composed = compose_kontakte_origin(kontakte=respelt, stored=stored)

        assert composed["trainer"]["birth_date"] is None


class TestWhatASeatsLinkReads:
    """What the team editor's seat row draws as lapsed and as undelivered, judged as the press judges the link."""

    ROW = ObjectId("6890a1b2c3d4e5f607240002")
    TODAY = "2026-04-01"
    PAST = "2026-03-31"
    SENT = FLOutboxStatus(state="sent", delivery=None)
    GIVEN_UP = FLOutboxStatus(state="abandoned", delivery=None)

    def read(self, *, kontakte: dict[str, Any], confirmations: dict[str, Any], states: dict[tuple[Any, str | None], FLOutboxStatus]) -> Any:
        row = {"_id": self.ROW, "kontakte": {"trainer_is_also": None, **kontakte}, "confirmations": confirmations}

        return with_link_state(row, today=self.TODAY, states=states)["confirmations"]

    def link(self, deadline: str) -> dict[str, Any]:
        return {"token_hashes": [], "sent_at": "2026-03-18", "declined_at": None, "deadline": deadline}

    def test_a_link_lapses_past_its_day_and_only_while_unanswered(self):
        """The deadline's own day still answers, and an answered seat has nothing left to collect."""

        links = self.read(
            kontakte={
                "trainer": kontaktperson_document("Bramblewick"),
                "ansprechperson": kontaktperson_document("Quillhilde"),
                "stellvertretung": kontaktperson_document("Wraxlington", confirmed_at=self.PAST),
            },
            confirmations={"trainer": self.link(self.PAST), "ansprechperson": self.link(self.TODAY), "stellvertretung": self.link(self.PAST)},
            states={},
        )

        assert {seat: link["expired"] for seat, link in links.items()} == {"trainer": True, "ansprechperson": False, "stellvertretung": False}

    def test_a_declined_seat_never_lapses(self):
        """A decline is an answer too, so a declined seat past its deadline has nothing left to collect."""

        links = self.read(
            kontakte={"trainer": kontaktperson_document("Bramblewick")},
            confirmations={"trainer": {**self.link(self.PAST), "declined_at": self.PAST}},
            states={},
        )

        assert links["trainer"]["expired"] is False

    def test_each_seat_reads_the_mail_owed_about_it(self):
        links = self.read(
            kontakte={"trainer": kontaktperson_document("Bramblewick"), "ansprechperson": kontaktperson_document("Quillhilde")},
            confirmations={"trainer": self.link(self.TODAY), "ansprechperson": self.link(self.TODAY)},
            states={(self.ROW, "ansprechperson"): self.GIVEN_UP},
        )

        assert (links["trainer"]["delivery"], links["ansprechperson"]["delivery"]) == (None, self.GIVEN_UP)

    def test_a_trainer_holding_another_seat_reads_that_seats_mail(self):
        """One link answers both seats and its mail was owed about the mirrored one, so the Trainer's row reads a mail keyed elsewhere."""

        person = kontaktperson_document("Bramblewick")
        link = self.link(self.TODAY)

        links = self.read(
            kontakte={"trainer": person, "ansprechperson": person, "trainer_is_also": "ansprechperson"},
            confirmations={"trainer": link, "ansprechperson": link},
            states={(self.ROW, "ansprechperson"): self.SENT},
        )

        assert (links["trainer"]["delivery"], links["ansprechperson"]["delivery"]) == (self.SENT, self.SENT)
