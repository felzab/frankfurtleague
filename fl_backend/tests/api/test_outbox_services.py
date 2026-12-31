from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any, get_args

import pytest
from bson import ObjectId
from pydantic import ValidationError

from app.api.invitations.services import confirmed_recipients, owed_invitation_mails
from app.api.outbox.schemas import (
    FLAddressChangeEffectiveData,
    FLBanData,
    FLDeletionNoticeData,
    FLOutboxTeam,
    FLSpielMailAppointment,
    FLSpielNoticeData,
)
from app.api.outbox.services import (
    DELIVERY_DEADLINE,
    LEASE_DURATION,
    PAGE,
    REPETITION_AFTER,
    RETENTION,
    OwedMail,
    final_update,
    retry_update,
    row_of,
)
from app.api.registrierungen.services import confirmation_mail
from app.api.spielbestaetigungen.services import austritt_notices_of, team_mails
from app.core import clock
from app.core.collections import Collection
from app.main import FLFetchTimeoutMs, FLMailTimeoutMs
from app.readback import RECORD_MODELS

APPOINTMENT = FLSpielMailAppointment(team1="Adler", team2="Bieber", date="2026-05-02", time="10:00:00")

# The last half minute of summer time, so each span below crosses the clock falling back.
BEFORE_THE_CLOCK_FALLS_BACK = datetime(2026, 10, 25, 2, 59, 30, tzinfo=clock.GERMANY)

MAIL = OwedMail(
    key="ban/1",
    to="nora.neu@beispielschule.example.org",
    data=FLBanData(kind="ban", ban_reason="Falsches Geburtsdatum", last_day="2131-12-31"),
    reference=None,
    link=None,
)


SAISON_ID = "2026"
OWN, OPPONENT = ObjectId("6890a1b2c3d4e5f607f40001"), ObjectId("6890a1b2c3d4e5f607f40002")
SEATED = {"trainer": {"email": "theo@beispielschule.example.org", "einwilligung": {"confirmed_at": "2026-03-01"}}}
# Ahead of the first fixture below, so an exit read then still owes its notice, and past the second's kick-off.
AUSTRITT_READ = datetime(2026, 4, 20, 12, tzinfo=clock.GERMANY)


def test_every_mail_to_a_team_s_seats_names_the_team_it_goes_to():
    """Unnamed, the hand-out cannot drop a mail whose seat changed hands before it went, and nothing else fails."""

    request = FLSpielNoticeData(kind="spiel_cancelled", appointment=APPOINTMENT, sonderereignis="ausgefallen")
    row = {"_id": ObjectId(), "saison_id": SAISON_ID, "party": {"kind": "team", "team_id": OWN}}
    spiel = {"team1": {"team_id": OWN}, "team2": {"team_id": OPPONENT}, "date": "2026-05-02", "time": "10:00:00"}
    junctions = {
        OWN: {"_id": ObjectId(), "team_id": OWN, "name": "Adler", "kontakte": SEATED},
        OPPONENT: {"_id": ObjectId(), "team_id": OPPONENT, "name": "Bieber", "kontakte": SEATED},
    }

    owed = [
        *team_mails(spielbestaetigung_raw=row, kontakte=SEATED, data=request, occasion="cancelled"),
        *owed_invitation_mails(
            invitation_id=ObjectId(),
            token="Token",
            team_id=OWN,
            team_name="Adler",
            saison_id=SAISON_ID,
            recipients=confirmed_recipients(kontakte=SEATED),
            occasion="dispatch",
            replaces_mailed_link=False,
            registrierung={"open": True, "end": "2026-03-31"},
            today="2026-03-01",
        ),
    ]
    (notice,) = austritt_notices_of(saison_id=SAISON_ID, team_id=OWN, spiele=[spiel], junctions=junctions, now=AUSTRITT_READ)[
        junctions[OPPONENT]["_id"]
    ]

    assert [mail.team for mail in owed] == [FLOutboxTeam(saison_id=SAISON_ID, team_id=OWN)] * 2
    # The Austritt notice names the opponent it goes to, never the departed club its reference names.
    assert notice.team == FLOutboxTeam(saison_id=SAISON_ID, team_id=OPPONENT)


def test_an_austritt_after_kick_off_tells_the_opponent_nothing_of_that_spiel():
    """A match kicked off, its result not yet in, is no slot to come: the opponent would be told of a match already played."""

    spiel = {"team1": {"team_id": OWN}, "team2": {"team_id": OPPONENT}, "date": "2026-04-18", "time": "10:00:00", "ergebnis": None}
    junctions = {
        OWN: {"_id": ObjectId(), "team_id": OWN, "name": "Adler", "kontakte": SEATED},
        OPPONENT: {"_id": ObjectId(), "team_id": OPPONENT, "name": "Bieber", "kontakte": SEATED},
    }

    assert austritt_notices_of(saison_id=SAISON_ID, team_id=OWN, spiele=[spiel], junctions=junctions, now=AUSTRITT_READ) == {}


def run_for(instant: datetime) -> timedelta:
    """Measured in UTC: two values of one zone subtract as their wall clocks do, which would hide the very hour held here."""

    return instant.astimezone(UTC) - BEFORE_THE_CLOCK_FALLS_BACK.astimezone(UTC)


def test_each_span_runs_its_whole_length_across_a_clock_change():
    """Added to a Berlin value each would be the wall clock's, an hour out: a retried mail waiting sixty-one minutes rather than one."""

    owed = row_of(MAIL, now=BEFORE_THE_CLOCK_FALLS_BACK, secret=None, valid_until=None)
    lapsing = row_of(MAIL, now=BEFORE_THE_CLOCK_FALLS_BACK, secret=None, valid_until=BEFORE_THE_CLOCK_FALLS_BACK)

    assert {
        "deadline": run_for(owed["deadline"]),
        "erased": run_for(owed["erase_at"]),
        "erased past a stated lapse": run_for(lapsing["erase_at"]),
        "settled": run_for(final_update("sent", now=BEFORE_THE_CLOCK_FALLS_BACK)["$min"]["erase_at"]),
        "retried": run_for(retry_update(now=BEFORE_THE_CLOCK_FALLS_BACK)["$set"]["leased_until"]),
    } == {
        "deadline": DELIVERY_DEADLINE,
        "erased": DELIVERY_DEADLINE + RETENTION,
        "erased past a stated lapse": RETENTION,
        "settled": RETENTION,
        "retried": REPETITION_AFTER,
    }


@pytest.mark.parametrize(
    "data",
    [
        pytest.param(FLDeletionNoticeData(kind="deletion_notice", saison_id=None), id="the notice an erasure spares"),
        pytest.param(
            FLAddressChangeEffectiveData(kind="address_change_effective", instant=BEFORE_THE_CLOCK_FALLS_BACK), id="the replaced address's"
        ),
    ],
)
def test_a_row_no_erasure_reaches_goes_at_its_deadline(data: Any):
    """Catches the row kept a retention longer: it holds an address the person's erasure no longer finds, past the erasure."""

    row = row_of(replace(MAIL, data=data), now=BEFORE_THE_CLOCK_FALLS_BACK, secret=None, valid_until=None)

    assert run_for(row["erase_at"]) == DELIVERY_DEADLINE


def test_a_links_mail_may_go_until_the_link_ends():
    """Given up at the delivery deadline instead, a pupil's mail held up by a spent quota never goes, and the registration lapses unasked."""

    mail = confirmation_mail(
        registrierung_id=ObjectId(), key="registrierungen/1", address="pia@example.org", team="Adler", saison_id="2627", deadline="2026-10-25"
    )

    assert mail.valid_until == datetime(2026, 10, 26, tzinfo=clock.GERMANY)


def test_a_recipient_read_off_a_row_stored_unfolded_is_owed_in_the_fold():
    """A grant pasted by hand in capitals owes its holder's notices: stored as read, every lookup by address misses the row."""

    row = row_of(
        replace(MAIL, to=f" Nora.Neu@BeispielSchule.example.org{chr(0xA0)}"), now=BEFORE_THE_CLOCK_FALLS_BACK, secret=None, valid_until=None
    )

    assert row["to"] == "nora.neu@beispielschule.example.org"


@pytest.mark.parametrize("missing", ["data", "secret"])
def test_the_read_back_refuses_an_open_row_lacking_a_key_the_hand_out_reads(missing: str):
    """Passed, a row written by hand without the key fails every claim of the Postausgang, and no mail behind it goes."""

    # A settled row, emptied of both by its final state, still passes: the database tier reads back what each case leaves.
    stored = {"_id": ObjectId(), **row_of(MAIL, now=BEFORE_THE_CLOCK_FALLS_BACK, secret=None, valid_until=None)}
    del stored[missing]

    with pytest.raises(ValidationError, match="An open row stores its data and its secret"):
        RECORD_MODELS[Collection.OUTBOX].model_validate(stored, extra="forbid")


def test_the_lease_outlasts_a_page_of_sends_and_reports_at_their_bounds():
    """A claim's rows go to the next drain once its lease lapses, so a page outliving it is sent twice, killing the first link."""

    (call_ms,) = get_args(FLFetchTimeoutMs.__value__)
    (send_ms,) = get_args(FLMailTimeoutMs.__value__)
    call = timedelta(milliseconds=call_ms)
    send = timedelta(milliseconds=send_ms)

    # The claim's own answer, then each send and the report after it.
    assert call + PAGE * (send + call) < LEASE_DURATION
