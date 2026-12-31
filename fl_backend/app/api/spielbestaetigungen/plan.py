"""What a pass asks and tells the parties of one fixture, judged on what one transaction read of it."""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any, Literal

from bson import ObjectId

from app.api.bewerbungen.services import person_of
from app.api.outbox.schemas import (
    FLOutboxData,
    FLSpielEinteilungData,
    FLSpielEinteilungLiftedData,
    FLSpielMailAnsetzung,
    FLSpielMailAppointment,
    FLSpielMovedData,
    FLSpielNoticeData,
    FLSpielReinstatedData,
    FLSpielRequestData,
)
from app.api.outbox.services import OwedMail
from app.api.spielbestaetigungen.schemas import FLSpielbestaetigungClosedReason
from app.api.spielbestaetigungen.services import (
    REASON_OWN_DECLINE,
    a_whole_slot,
    ansetzung_values_of,
    answers_at_its_end,
    austritte_of,
    compose_ansetzung,
    compose_closing_update,
    compose_spielbestaetigung,
    compose_told,
    deadline_of,
    holds_its_question,
    kostenanteil_data_of,
    kostenanteil_of,
    parties_due,
    party_key,
    reason_to_close,
    reference_of,
    settled_share_of,
    slot_named,
    spiel_mail_ansetzung_from_spiel,
    spiel_mail_ansetzung_of,
    still_a_party,
    team_mails,
    to_come,
    view_ansetzung_of,
    was_discarded,
)
from app.api.spiele.schemas import team_id_of
from app.core import clock
from app.core.clock import days_after
from app.shared.einwilligung import seat_is_confirmed
from app.shared.schemas.bounds import SPIEL_REMINDER_DAYS
from app.shared.schemas.literals import SIGNATORY_SEATS, FLSpielSide


@dataclass(frozen=True)
class SpielState:
    """One fixture as a transaction read it at `now`: named through the join, beside all its rows and whoever a mail may reach."""

    spiel: Mapping[str, Any]
    # Oldest first, so a party's last row is its newest, which holds what the party was last told.
    rows: Sequence[Mapping[str, Any]]
    # The season row of each club the fixture fields or a row names, by club.
    junctions: Mapping[Any, Mapping[str, Any]]
    # The address of each referee the fixture books or a row names, by referee.
    schiedsrichter: Mapping[Any, str]
    now: datetime

    @property
    def today(self) -> str:
        return clock.german_day(self.now)

    def reason(self, *, party: Mapping[str, Any], ansetzung: Mapping[str, Any]) -> FLSpielbestaetigungClosedReason | None:
        """Why this Ansetzung no longer holds for this party, `None` where the fixture still stands on it."""

        row = {"party": party, "ansetzung": ansetzung}

        return reason_to_close(row=row, spiel=self.spiel, austritte=austritte_of(self.junctions.values()), now=self.now)

    def stands_for(self, party: Mapping[str, Any]) -> bool:
        """Whether the fixture holds a whole slot to come for this party."""

        return a_whole_slot(self.spiel) and self.reason(party=party, ansetzung=compose_ansetzung(self.spiel)) is None

    def slot(self, ansetzung: Mapping[str, Any]) -> FLSpielMailAppointment:
        return slot_named(ansetzung=ansetzung, spiel=self.spiel, junctions=self.junctions.values())


@dataclass
class SpielPlan:
    """One fixture's writes and mails, written whole or not at all, so a club is never asked while its opponent waits."""

    inserts: list[dict[str, Any]] = field(default_factory=list)
    # The fields each stored row is given, by row.
    changes: dict[Any, dict[str, Any]] = field(default_factory=dict)
    mails: list[OwedMail] = field(default_factory=list)
    closed: int = 0
    asked: int = 0
    reminded: int = 0


def plan_of(state: SpielState) -> SpielPlan:
    """Close each row its fixture left, ask each party due, and tell each party told before what has changed since."""

    plan = SpielPlan()
    for row in filter(holds_its_question, state.rows):
        reason = state.reason(party=row["party"], ansetzung=row["ansetzung"])
        if reason is not None:
            matched = answers_at_its_end(spielbestaetigung_raw=row, spiel=state.spiel, reason=reason)
            # A discard's end keeps the mark of what it answered.
            plan.changes[row["_id"]] = compose_closing_update(reason=reason, discarded=was_discarded(row), matched=matched)["$set"]
            plan.closed += 1

    # A fixture asked about before is asked about a change at once, however far out it went.
    due = {
        party_key(party): party
        for party in parties_due(
            spiel=state.spiel, austritte=austritte_of(state.junctions.values()), now=state.now, asked_before=bool(state.rows)
        )
        # Only a hand edit books a referee no record holds: nobody to ask, and no reason to leave the clubs unasked.
        if party["kind"] == "team" or party["schiedsrichter_id"] in state.schiedsrichter
    }
    newest = {party_key(row["party"]): row for row in state.rows}
    for key in {**newest, **due}:
        row = newest.get(key)
        holds = row is not None and row["_id"] not in plan.changes and holds_its_question(row)
        minted = None
        if key in due and not holds:
            told = None if row is None else _told_of(row)
            minted = compose_spielbestaetigung(row_id=ObjectId(), spiel=state.spiel, party=due[key], today=state.today, told=told)
            plan.inserts.append(minted)

        mails, fields = _owed_on(state, minted or newest[key], holds=holds or minted is not None)
        plan.mails += mails
        plan.asked += "asked_at" in fields
        plan.reminded += "reminded_at" in fields
        if minted is not None:
            minted.update(fields)
        elif fields:
            plan.changes.setdefault(newest[key]["_id"], {}).update(fields)

    return plan


def _owed_on(state: SpielState, row: Mapping[str, Any], *, holds: bool) -> tuple[list[OwedMail], dict[str, Any]]:
    """The mails a party's newest row owes it now, and the fields the row is given with them."""

    # One mail tells a party everything: a question about the fixture as it stands names what changed too.
    if holds and row.get("answer") is None and row["closed"] is None:
        told = compose_told(spiel=state.spiel, party=row["party"])
        if row["asked_at"] is None:
            # From the day it is asked, which for a club that had nobody to ask may lie past the deadline its row was minted with.
            row = {**row, "deadline": deadline_of(date=state.spiel["date"], today=state.today)}
            if mails := _question(state, row):
                return mails, {"asked_at": state.today, "deadline": row["deadline"], "told": told}
        if _reminder_is_due(row, today=state.today) and (mails := _mails_to(state, row, _request(state, row, "spiel_reminder"), "reminder")):
            return mails, {"reminded_at": state.today, "told": told}

    told, owed = _told_of(row), []
    for news_of in (_slot_news, _share_news):
        news = None if told is None else news_of(state, row["party"], told)
        if news is None:
            continue
        data, told_then = news
        # A key of its own for every notice: what the row says was told, written beside it, is what keeps it from going twice.
        mails = _mails_to(state, row, data, f"{data.kind}/{ObjectId()}")
        if mails:
            owed += mails
            told = told_then

    return owed, {"told": told} if owed else {}


def _told_of(row: Mapping[str, Any]) -> Mapping[str, Any] | None:
    """What the row's party was last told of the fixture, `None` where no mail ever named it."""

    told = row["told"]
    # A referee who declined knows it themselves, and no mail says so.
    if told is not None and (row["closed"] or {}).get("reason") == REASON_OWN_DECLINE:
        return {**told, "off": "schiedsrichter_switched"}

    return told


def _mails_to(state: SpielState, row: Mapping[str, Any], data: FLOutboxData, occasion: str) -> list[OwedMail]:
    """A row's mail to its party: one to a referee, one to each confirmed seat of a club."""

    party = row["party"]
    if party["kind"] == "schiedsrichter":
        address = state.schiedsrichter.get(party["schiedsrichter_id"])
        if address is None:
            return []
        reference = reference_of(spielbestaetigung_id=row["_id"], seat=None)
        return [OwedMail(key=f"spielbestaetigung/{row['_id']}/{occasion}", to=address, data=data, reference=reference)]

    # A replaced club's people left with its season row, so nobody is told.
    kontakte = state.junctions.get(party["team_id"], {}).get("kontakte")

    return team_mails(spielbestaetigung_raw=row, kontakte=kontakte, data=data, occasion=occasion)


def _question(state: SpielState, row: Mapping[str, Any]) -> list[OwedMail]:
    """A party's first mail about the slot its row holds: a referee's Einteilung, or a club's request."""

    if row["party"]["kind"] == "schiedsrichter":
        moved_from, reinstated, spielort_changed = _changed_since(state, row)
        data = FLSpielEinteilungData(
            kind="spiel_einteilung",
            ansetzung=spiel_mail_ansetzung_of(view_ansetzung_of(state.spiel)),
            payment=state.spiel["schiedsrichter"]["payment"],
            moved_from=moved_from,
            reinstated=reinstated,
            spielort_changed=spielort_changed,
        )
        return _mails_to(state, row, data, "einteilung")

    # On the seats, since a mailbox names a person holding two by the first: a request the Trainer alone may read would
    # stamp the row, and a signatory confirming later would never be asked.
    kontakte = state.junctions[row["party"]["team_id"]].get("kontakte")
    if state.today >= state.spiel["date"] or not any(seat_is_confirmed(person_of(kontakte, seat)) for seat in SIGNATORY_SEATS):
        return []

    return _mails_to(state, row, _request(state, row, "spiel_request"), "request")


def _keeps_its_hour(spiel: Mapping[str, Any], ansetzung: Mapping[str, Any]) -> bool:
    """Whether the fixture stands on the day and hour of the slot a party was last told."""

    return (spiel.get("date"), spiel.get("time")) == (ansetzung["date"], ansetzung["time"])


def _changes_the_spielort(spiel: Mapping[str, Any], ansetzung: Mapping[str, Any]) -> bool:
    """Whether the fixture holds another ground than the slot a party was last told; one taken away leaves none to name."""

    spielort_id = compose_ansetzung(spiel)["spielort_id"]

    return spielort_id not in (None, ansetzung.get("spielort_id"))


def _changed_since(state: SpielState, row: Mapping[str, Any]) -> tuple[FLSpielMailAppointment | None, bool, bool]:
    """What a question names beside its slot: the slot last told where another, a call-off of this one lifted, and a ground not told yet."""

    told = _told_of(row)
    # A referee told the booking is off is booked afresh, whatever the slot was then.
    if told is None or told["off"] in ("schiedsrichter_switched", "austritt"):
        return None, False, False
    spielort_changed = _changes_the_spielort(state.spiel, told["ansetzung"])
    if told["off"] == "cancelled" and _keeps_its_hour(state.spiel, told["ansetzung"]):
        return None, True, spielort_changed
    if ansetzung_values_of(told["ansetzung"]) == ansetzung_values_of(compose_ansetzung(state.spiel)):
        return None, False, False

    return state.slot(told["ansetzung"]), False, spielort_changed


def _request(state: SpielState, row: Mapping[str, Any], kind: Literal["spiel_request", "spiel_reminder"]) -> FLSpielRequestData:
    spiel, side = state.spiel, _side_of(state, row["party"])
    moved_from, reinstated, spielort_changed = _changed_since(state, row)
    kostenanteil = kostenanteil_of(spiel=spiel, asked_on=state.today)

    return FLSpielRequestData(
        kind=kind,
        team=spiel[side]["name"],
        team_id=row["party"]["team_id"],
        saison_id=row["saison_id"],
        spiel_nr=spiel["spiel_nr"],
        ansetzung=spiel_mail_ansetzung_of(view_ansetzung_of(spiel)),
        deadline=row["deadline"],
        kostenanteil_mietpreis=kostenanteil.mietpreis,
        kostenanteil_payment=kostenanteil.payment,
        kostenanteil_due_on=kostenanteil.due_on,
        moved_from=moved_from,
        reinstated=reinstated,
        spielort_changed=spielort_changed,
        # Told of the fixture before, the club may have paid.
        asked_again=kind == "spiel_request" and row["told"] is not None,
    )


def _side_of(state: SpielState, party: Mapping[str, Any]) -> FLSpielSide:
    return "team1" if team_id_of(state.spiel, "team1") == party["team_id"] else "team2"


def _reminder_is_due(row: Mapping[str, Any], *, today: str) -> bool:
    """Whether a club's one reminder goes today: never to a club asked on this same day, whose request is the day's one message."""

    return (
        row["party"]["kind"] == "team"
        and row["reminded_at"] is None
        and row["asked_at"] not in (None, today)
        and row["deadline"] == days_after(day=today, days=SPIEL_REMINDER_DAYS)
    )


def _moved(state: SpielState, left: Mapping[str, Any], *, moved_to: FLSpielMailAnsetzung | None, stays: bool) -> FLSpielMovedData:
    return FLSpielMovedData(
        kind="spiel_moved",
        appointment=state.slot(left),
        moved_to=moved_to,
        spielort_changed=moved_to is not None and _changes_the_spielort(state.spiel, left),
        stays=stays,
    )


def _slot_news(state: SpielState, party: Mapping[str, Any], told: Mapping[str, Any]) -> tuple[FLOutboxData, Mapping[str, Any]] | None:
    """The notice of what became of the slot a party was last told, and what the party is told then."""

    spiel, left = state.spiel, told["ansetzung"]
    if told["off"] is not None:
        # A referee taken off and booked again hears it from an Einteilung alone.
        if not state.stands_for(party) or (party["kind"] == "schiedsrichter" and told["off"] != "cancelled"):
            return None
        as_it_stands = compose_ansetzung(spiel)
        back = (
            FLSpielReinstatedData(kind="spiel_reinstated", appointment=state.slot(as_it_stands))
            if _keeps_its_hour(spiel, left) and not _changes_the_spielort(spiel, left)
            # On another day, hour or ground it takes place as a match moved there, never as one more match.
            else _moved(state, left, moved_to=spiel_mail_ansetzung_from_spiel(spiel), stays=True)
        )
        return back, {**told, "ansetzung": as_it_stands, "off": None}

    reason = state.reason(party=party, ansetzung=left)
    stays = still_a_party(party, spiel=spiel)
    # Told while either slot is still to come, by its kick-off: judged by the day, a change entered between a kick-off and
    # the next pass would be told or not by when that pass ran.
    if reason == "ansetzung_changed" and stays:
        if not to_come(left, now=state.now) and not to_come(spiel, now=state.now):
            return None
        moved_to = spiel_mail_ansetzung_from_spiel(spiel)
        # Only the other side is open: the day and hour told still hold, and the next question names the new pairing.
        if moved_to is None and _keeps_its_hour(spiel, left):
            return None
        moved = _moved(state, left, moved_to=moved_to, stays=True)
        # Told no new slot, the party waits for one, as after a call-off.
        return moved, {**told, "off": reason} if moved_to is None else {**told, "ansetzung": compose_ansetzung(spiel)}

    if not to_come(left, now=state.now):
        return None

    data: FLOutboxData
    match reason:
        case "ansetzung_changed":
            data = _moved(state, left, moved_to=None, stays=False)
        case "cancelled":
            data = FLSpielNoticeData(kind="spiel_cancelled", appointment=state.slot(left), sonderereignis=spiel["sonderereignis"])
        # A club hears of an exit at the exit's own write.
        case "schiedsrichter_switched" | "austritt" if party["kind"] == "schiedsrichter":
            data = FLSpielEinteilungLiftedData(kind="spiel_einteilung_lifted", appointment=state.slot(left))
        case _:
            return None

    return data, {**told, "off": reason}


def _share_news(state: SpielState, party: Mapping[str, Any], told: Mapping[str, Any]) -> tuple[FLOutboxData, Mapping[str, Any]] | None:
    """The notice of a club's share where it differs from the one last stated, and what the club is told then."""

    share = settled_share_of(state.spiel)
    if party["kind"] != "team" or told["off"] is not None or share in (None, told["share"]) or not state.stands_for(party):
        return None

    return kostenanteil_data_of(spiel=state.spiel, side=_side_of(state, party), today=state.today), {**told, "share": share}
