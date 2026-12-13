from datetime import datetime
from typing import Annotated, Literal, Self

from pydantic import BaseModel, Field, model_validator

from app.api.spielberichte.schemas import FLSpielberichtTeam
from app.api.spieler.schemas import FLSpielerRolle
from app.core.crud import Anchored
from app.core.exceptions import rule_refusal
from app.shared.schemas.bounds import AUFSTELLUNG_STARTERS_MAX
from app.shared.schemas.custom import CustomDateString, CustomObjectId, CustomTimeString, CustomVersion
from app.shared.schemas.literals import FLAufstellungFormation, FLSaisonPhase, FLSaisonStatus, FLSonderereignis, FLSpielerPosition
from app.shared.schemas.responses import BasePayload, BaseReadModel

# The most pupils one line-up names, far above any squad: the squad itself is the rule a save is judged by, and this
# only bounds what a request may carry.
AUFSTELLUNG_ENTRIES_MAX = 60

# Where the clock alone stands against the fixture's kick-off, whether or not a line-up is stored; `locked` binds the
# team alone.
type FLAufstellungPhase = Literal["open", "overdue", "locked"]


class FLAufstellungEntry(BasePayload):
    """One pupil a club fields in one match: on the pitch from the start, or on the bench.

    A null `spieler_id` names nobody: a pupil erased after the match was played, whose place in it stands.
    """

    spieler_id: CustomObjectId | None
    starts: bool
    # The starter's spot among the formation's eleven, 0 the keeper, then each line from the back, left to right; null on
    # the bench and under `ohne`.
    slot: Annotated[int, Field(ge=0, le=AUFSTELLUNG_STARTERS_MAX - 1)] | None


class FLAufstellung(Anchored):
    """One club's line-up for one fixture, keyed by the club, so a knockout correction re-fielding a side leaves it the club's own."""

    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    saison_id: str
    spiel_id: CustomObjectId
    team_id: CustomObjectId
    formation: FLAufstellungFormation
    # In the order the save sent them; an emptied line-up is an empty list, never a removed document.
    spieler: list[FLAufstellungEntry]
    version: int


class FLAufstellungPayload(BasePayload):
    """A club's whole line-up for one fixture, written wholesale."""

    formation: FLAufstellungFormation
    spieler: Annotated[list[FLAufstellungEntry], Field(max_length=AUFSTELLUNG_ENTRIES_MAX)]
    # The document's `version` the screen was served, null where it showed no line-up: required with no default, since
    # an omitted one would check nothing.
    version: CustomVersion | None

    @model_validator(mode="after")
    def the_list_names_each_pupil_and_spot_once_and_eleven_starters_at_most(self) -> Self:
        named = [entry.spieler_id for entry in self.spieler if entry.spieler_id is not None]
        if len(set(named)) != len(named):
            raise rule_refusal("spieler_named_twice", "a line-up names a pupil once")
        if sum(entry.starts for entry in self.spieler) > AUFSTELLUNG_STARTERS_MAX:
            raise rule_refusal("starters_exceed_eleven", "more starters than a side fields", {"max": AUFSTELLUNG_STARTERS_MAX})
        # A starter with no spot would vanish from the pitch, and two on one spot would hide one, a nameless one's included.
        if any(entry.slot is not None and not entry.starts for entry in self.spieler):
            raise rule_refusal("slot_without_start", "a spot is a starter's")
        slots = [entry.slot for entry in self.spieler if entry.slot is not None]
        if len(set(slots)) != len(slots):
            raise rule_refusal("slot_named_twice", "a line-up holds each spot once")
        drawn = self.formation != "ohne"
        if any((entry.slot is not None) != drawn for entry in self.spieler if entry.starts):
            raise rule_refusal("slot_against_formation", "under a formation every starter holds a spot, and under none no starter does")

        return self


class FLAufstellungSpiel(BaseModel):
    """The fixture a line-up is for, as its screen states it, with the matchday the screen's lead names it by."""

    spiel_id: CustomObjectId
    saison_id: str
    saison_phase: FLSaisonPhase
    # The matchday's stored `position`.
    spieltag_position: int = Field(ge=1)
    count_spieltage_in_phase: int = Field(ge=1)
    # The match for third place shares the Finale's matchday.
    for_third_place: bool
    date: CustomDateString | None
    time: CustomTimeString | None
    team1: FLSpielberichtTeam | None
    team2: FLSpielberichtTeam | None
    # What befell the fixture, so the screen draws it as every match block does and asks for no line-up it needs no more.
    sonderereignis: FLSonderereignis | None


class FLAufstellungSpieler(BaseModel):
    """A pupil a line-up may name or names, as the club's own people read them: the whole surname, and what their squad row holds.

    Both names null where no record holds the pupil.
    """

    spieler_id: CustomObjectId
    first_name: str | None
    last_name: str | None
    nummer: str | None
    position: FLSpielerPosition | None
    rolle: FLSpielerRolle | None
    # A nominee is named only while the line-up names fewer than eleven regular players, and no more of them than the gap.
    is_nachnominiert: bool


class FLAufstellungMarks(BaseReadModel):
    """What a team's read serves about a line-up: whether one is stored, and where the clock stands against its fixture's kick-off.

    Two facts and the instants it is due and locks at, never one combined state: a page calls a line-up due where it is
    `open` with none stored, and overdue where the due mark has passed with none stored.
    """

    # A line-up holding no entry counts as none stored.
    stored: bool
    phase: FLAufstellungPhase
    due_at: datetime
    locks_at: datetime


class FLAufstellungLastEntry(BaseModel):
    """One named starter of the club's last line-up, on the spot it held there."""

    spieler_id: CustomObjectId
    slot: int | None


class FLAufstellungLast(BaseModel):
    """The club's latest earlier line-up of the season that names a starter: its formation, its named starters' spots and its bench."""

    formation: FLAufstellungFormation
    spieler: list[FLAufstellungLastEntry]
    # The pupils it named on the bench, the nameless ones left out.
    bank: list[CustomObjectId]


class FLAufstellungResponse(BaseReadModel):
    """One club's line-up screen for one fixture: the squad to pick from, the stored line-up and what its save sends back.

    A finished season's line-up, which `saison_status` marks, is read-only.
    """

    spiel: FLAufstellungSpiel
    saison_status: FLSaisonStatus
    team_id: CustomObjectId
    # The club's live squad of the fixture's season, in shirt-number order.
    kader: list[FLAufstellungSpieler]
    # Every pupil the stored line-up names outside that squad, one ausgetragen since, so a stored entry keeps its row.
    named: list[FLAufstellungSpieler]
    # The stored line-up's formation, null where none is stored.
    formation: FLAufstellungFormation | None
    # The stored entries in saved order, the nameless ones a save sends back included; empty where none is stored, which
    # `version` tells apart from an emptied line-up.
    spieler: list[FLAufstellungEntry]
    # The document's count of writes, null where none is stored: a save sends it back.
    version: int | None
    # Null for a fixture holding no day or no hour, which owes no line-up and takes none.
    marks: FLAufstellungMarks | None
    # Null where the club holds no earlier line-up of the season naming a starter, so the editor offers nothing to copy.
    last: FLAufstellungLast | None


class FLAufstellungSummary(BaseReadModel):
    """A stored line-up as the match editor states it per side: how many pupils it names, and how many of them start."""

    count: int = Field(ge=0)
    starters: int = Field(ge=0)


class FLAufstellungEntryPublic(BaseReadModel):
    """One pupil of a line-up, as the base tier serves them; no record id.

    Where the entry names nobody, or the name is withheld, every field but `starts` and `slot` is null: a number or a
    captaincy beside a nameless row would say who it is, while a spot on the pitch does not.
    """

    first_name: str | None
    # The surname as an initial.
    last_name: str | None
    nummer: str | None
    rolle: FLSpielerRolle | None
    photo_id: CustomObjectId | None
    starts: bool
    # The starter's spot among the formation's eleven, 0 the keeper, then each line from the back, left to right; null on
    # the bench and under `ohne`.
    slot: int | None


class FLAufstellungPublic(BaseReadModel):
    """One club's line-up for the match and its formation, the named pupils in saved order and the nameless ones after them."""

    formation: FLAufstellungFormation
    spieler: list[FLAufstellungEntryPublic]


class FLAufstellungenPublic(BaseReadModel):
    """Each side's line-up, the one whose club the fixture fields there now, from one hour before kick-off.

    Null before then, and where none of that club's stands.
    """

    team1: FLAufstellungPublic | None
    team2: FLAufstellungPublic | None
