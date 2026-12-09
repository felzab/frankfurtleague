from collections.abc import Mapping
from datetime import datetime
from typing import Annotated, Any, Final, Literal, get_args

from bson import ObjectId
from pydantic import BaseModel, BeforeValidator, Field, TypeAdapter, model_validator

from app.api.teams.schemas import FLAustritt
from app.core import clock
from app.core.crud import Anchored
from app.core.exceptions import rule_refusal
from app.shared.schemas.bounds import SAISON_ID_LENGTH
from app.shared.schemas.custom import (
    CustomDateString,
    CustomErgebnisString,
    CustomNonEmptyString,
    CustomObjectId,
    CustomOptionalDateString,
    CustomOptionalString,
    CustomOptionalTimeString,
    CustomShorthand,
    CustomSpielNr,
    CustomTimeString,
    CustomVersion,
)
from app.shared.schemas.literals import (
    SIDES,
    FLAustrittType,
    FLGruppenNames,
    FLSaisonPhase,
    FLSonderereignis,
    FLSpielSide,
)
from app.shared.schemas.responses import BasePayload, BaseReadModel

# Each tuple below answers one question, whoever asks it, so two holding the same members agree by accident only.

# The fixtures that used up their slot: an abandoned match and one the league declared lost were played on the ground
# before the referee, and every other event records a non-event.
SONDEREREIGNIS_KEEPING_ITS_SLOT: tuple[FLSonderereignis | None, ...] = (None, "abgebrochen", "spielverlust_team1", "spielverlust_team2")

# The events barred from carrying a result, so they never award a point, where a no-show's awarded result stands among
# the games played.
SONDEREREIGNIS_WITHOUT_AN_ERGEBNIS: tuple[FLSonderereignis, ...] = ("ausgefallen", "annulliert")

# A no-show, an abandonment and a match declared lost each leave a record of the match, where a fixture called off or
# struck out leaves none.
SONDEREREIGNIS_PRODUCING_A_RECORD: tuple[FLSonderereignis, ...] = (
    "abgebrochen",
    "nichtantreten_team1",
    "nichtantreten_team2",
    "spielverlust_team1",
    "spielverlust_team2",
)

# What a fixture's confirmations read as a call-off once entered before the fixture's day: nobody is
# due at the ground, though the event decides the fixture.
SONDEREREIGNIS_CALLING_OFF_BEFORE_ITS_DAY: tuple[FLSonderereignis, ...] = (
    "nichtantreten_team1",
    "nichtantreten_team2",
)

# The fixtures the administrator's Übersicht asks nothing more of: each did not take place, and a no-show's result is
# composed from the season's rules; an abandonment, played until it stopped, is out.
SONDEREREIGNIS_OWING_NOTHING: tuple[FLSonderereignis, ...] = (
    "ausgefallen",
    "nichtantreten_team1",
    "nichtantreten_team2",
    "annulliert",
)

# The side that failed to appear, so the award goes the other way.
SONDEREREIGNIS_NO_SHOW: Mapping[str, FLSpielSide] = {
    "nichtantreten_team1": "team1",
    "nichtantreten_team2": "team2",
}

# The side the league declared a played match lost for, so the award goes the other way and the result played counts
# for nothing.
SONDEREREIGNIS_SPIELVERLUST: Mapping[str, FLSpielSide] = {
    "spielverlust_team1": "team1",
    "spielverlust_team2": "team2",
}

# The side the season's forfeit result goes against, a no-show's or a declared loss's: each names a side, so its result
# is composed and goes with that side's occupant.
SONDEREREIGNIS_FORFEITED_BY: Mapping[str, FLSpielSide] = {**SONDEREREIGNIS_NO_SHOW, **SONDEREREIGNIS_SPIELVERLUST}


def records_an_absence(*, side: str, sonderereignis: FLSonderereignis | None, saison_phase: FLSaisonPhase) -> bool:
    """Whether this state accounts for the named side's absence, which exempts the side from `eligibility_disqualified`."""

    # Directional, because a no-show composes a result the table scores: exempting the side that
    # turned up would credit a departed club the forfeit and put it back in the standings.
    stayed_away = SONDEREREIGNIS_NO_SHOW.get(sonderereignis or "") == side

    # A group fixture that awards nothing carries a departed club on either side legitimately; a knockout slot still
    # says who advances, and an abandoned fixture happened, so a departed club on it is the fault this rule catches.
    awards_nothing = sonderereignis in SONDEREREIGNIS_WITHOUT_AN_ERGEBNIS

    # Only `awards_nothing` takes the phase gate: a cancelled knockout advances nobody, where a no-show's result advances
    # the other side, which rests on `rules_forfeit_unentschieden_in_a_knockout` barring a level forfeit here.
    return stayed_away or (awards_nothing and saison_phase == "gruppenphase")


def is_unplayed(*, ergebnis: str | None, sonderereignis: FLSonderereignis | None) -> bool:
    """Whether a fixture is still to be played; `unplayed_filter` asks the same of stored fixtures."""

    # An abandoned fixture with no result still owes one, because a replay may follow; the two
    # states that award nothing owe nothing.
    return ergebnis is None and sonderereignis not in SONDEREREIGNIS_WITHOUT_AN_ERGEBNIS


def unplayed_filter() -> dict[str, Any]:
    """`is_unplayed` as a `spiele` filter."""

    return {"ergebnis": None, "sonderereignis": {"$nin": list(SONDEREREIGNIS_WITHOUT_AN_ERGEBNIS)}}


# The projection `has_taken_place` reads, beside the predicate: a field in one and not the other reads a played
# fixture as untouched.
TAKEN_PLACE_FIELDS: tuple[str, ...] = ("ergebnis", "sonderereignis", "team1.tore", "team2.tore")


def has_taken_place(spiel: Mapping[str, Any]) -> bool:
    """Whether this fixture happened, which is not `is_unplayed` negated, since a half-entered score reads unfinished there."""

    # An abandonment and a no-show each left a record of the match, where a fixture called off or struck out left none.
    if spiel.get("ergebnis") is not None or spiel.get("sonderereignis") in SONDEREREIGNIS_PRODUCING_A_RECORD:
        return True

    # A save keeps one side's goals while the other's are still blank, and stores no `ergebnis` until both are in.
    return any((spiel.get(slot) or {}).get("tore") is not None for slot in SIDES)


def is_played(*, date: str | None, time: str | None, now: datetime) -> bool:
    """Whether the fixture has been played at `now`: from its kick-off, or from its day where it holds no time."""

    if date is None:
        return False

    if time is None:
        return date <= clock.german_day(now)

    return clock.german_instant(date, time) <= now


def team_id_of(spiel: Mapping[str, Any], side: FLSpielSide) -> ObjectId | None:
    """The club a stored or joined fixture fields on `side`, or `None` for an open side or one holding anything but a mapping."""

    team_field = spiel.get(side)

    return team_field.get("team_id") if isinstance(team_field, Mapping) else None


# This competition's rounds, read off the `Literal` so no member can be missing: its declared order is the order they
# are played, which the rank, the knockout rounds and the qualifier bounds below all read.
PHASE_ORDER: tuple[FLSaisonPhase, ...] = get_args(FLSaisonPhase.__value__)

PHASE_RANK: Mapping[FLSaisonPhase, int] = {phase: rank for rank, phase in enumerate(PHASE_ORDER)}

KNOCKOUT_PHASES: tuple[FLSaisonPhase, ...] = PHASE_ORDER[1:]

# A knockout ladder halves each round down to one final, so the cap is what the phases can hold.
MAX_QUALIFIERS: int = 2 ** len(KNOCKOUT_PHASES)

# A bracket with semi-finals, so every K.-o.-Runde plays a match for third place and decides four places; a final alone
# would leave the podium two places short.
MIN_QUALIFIERS: int = 2 ** len(PHASE_ORDER[PHASE_RANK["halbfinale"] :])


# Declared before what references them: below, they resolve only through PEP 649 deferred
# annotations, so touching the core schema before the first validation raises `PydanticUserError`.
class FLSpielTeamFieldPayload(BaseModel):
    """One side of a fixture as the save sends it: the team and its goals.

    A name sent is ignored: a side's name and shorthand are its season row's, joined at read.
    """

    team_id: CustomObjectId
    tore: Annotated[int, Field(ge=0)] | None


# Nothing joined belongs here: the payload is written back wholesale, so a field added reaches the
# document on the next edit.
class FLSpielTeamField(FLSpielTeamFieldPayload):
    """One side of a fixture as stored: the team and its goals, its name joined at read."""


class FLSpielSideExited(BaseModel):
    """How a side's club left the season and from which day, as a fixture on or after that day serves it, never the reason."""

    austritt_type: FLAustrittType
    exited_since: CustomDateString


# Narrower than the season row: every public surface listing a fixture carries this side, and only a club's own page
# renders the free text a withdrawal names.
class FLSpielTeamFieldJoined(FLSpielTeamField):
    """One side as a read serves it: its club's name, shorthand and group in the season, its logo, and its exit."""

    # The season's own row, never the club's record: a past season keeps the name a club played it under.
    name: str = Field(min_length=1)
    shorthand: CustomShorthand
    gruppe: FLGruppenNames
    # The club's own, whatever the season; null where none stands.
    logo_id: CustomObjectId | None
    # Judged against the fixture's own day, never today's, since a cached read is cleared by writes alone; null on a
    # fixture dated before the exit, which the club played.
    exited: FLSpielSideExited | None


class FLSpielTeamFieldJoinedInternal(FLSpielTeamFieldJoined):
    """The same side with its club's way out of the season, null while it has not left; on no endpoint, so no response carries a reason."""

    # Every fielded club holds its season's row, which every write requires of a newly fielded side.
    austritt: FLAustritt | None


# Private, so the stored, the sent and the served shapes state the booked id once and publish no component of their own.
class _SpielortBooking(BaseModel):
    spielort_id: CustomObjectId


class FLSpielortFieldPayload(_SpielortBooking, BasePayload):
    """The venue as the save sends it: which ground, and what this fixture pays for it."""

    # No default, and it stays on the payload where the name does not: this is the fixture's own rent
    # rather than a copy of the venue's current default.
    mietpreis: int = Field(ge=0)


class FLSpielortFieldRecord(_SpielortBooking):
    """The venue as a fixture stores it: which ground, and what this fixture pays for it."""

    mietpreis: int = Field(ge=0)


class FLSpielortFieldPublic(_SpielortBooking):
    """The venue as the public reads serve it: which ground, its current name and where to find it, without the rent."""

    name: str = Field(min_length=1)
    maps_query: str = Field(min_length=1)


class FLSpielortField(FLSpielortFieldPublic):
    """The venue as the admin reads serve it, the rent included."""

    mietpreis: int = Field(ge=0)


def public_schiedsrichter_name(name: str | None) -> str | None:
    """A referee's name as a public read serves it: its first word and the last one's initial, nothing between them published."""

    # A booking naming nobody stays nameless: an initial composed for a name nobody holds would read as a name.
    if name is None:
        return None

    first_name, separator, rest = name.partition(" ")

    if not separator:
        return name

    # The reduction is the privacy measure, so two referees whose names reduce to one string are
    # indistinguishable on the public page deliberately: a disambiguator would undo it.

    # Sliced on a `str`, which is by code point as `$substrCP` is: a byte slice halves `Öztürk`.
    return f"{first_name} {rest.rpartition(' ')[2][:1]}."


# Private, so the shapes state the booked id once; a null id names nobody, a referee erased after the match was played,
# whose fee for it stands.
class _SpielSchiedsrichterBooking(BaseModel):
    schiedsrichter_id: CustomObjectId | None


# On a private base, so the admin shape carries the name without the reduction the public one applies.
class _SpielSchiedsrichterNamed(BaseModel):
    # Nullable, unlike the venue's: an erasure leaves a played match's booking naming nobody.
    name: CustomNonEmptyString | None


class FLSpielSchiedsrichterFieldPayload(_SpielSchiedsrichterBooking, BasePayload):
    """The referee as the save sends it: who, and what this fixture pays them."""

    payment: int = Field(ge=0)


class FLSpielSchiedsrichterFieldRecord(_SpielSchiedsrichterBooking):
    """The referee as a fixture stores them: who, and what this fixture pays them."""

    payment: int = Field(ge=0)


class FLSpielSchiedsrichterFieldPublic(_SpielSchiedsrichterNamed, BaseReadModel):
    """The referee as the public reads serve it: a forename and a surname initial where they consented, else no name.

    Neither the payment, the referee's id nor the consent deciding the name is served: the name is the answer.
    """

    # Withheld unless the join says otherwise, so a join answering nothing costs a name rather than publishing one.
    name_is_public: bool = Field(default=False, exclude=True)

    @model_validator(mode="after")
    def _publish_the_name_by_einwilligung(self) -> FLSpielSchiedsrichterFieldPublic:
        # On the model and not in the pipeline: one aggregation feeds both tiers, so a stage
        # reducing there would reduce the admin editor's read with it.
        self.name = public_schiedsrichter_name(self.name) if self.name_is_public else None
        return self


# Named first so the id leads the fields, as the payload's does.
class FLSpielSchiedsrichterField(_SpielSchiedsrichterNamed, _SpielSchiedsrichterBooking):
    """The referee as the admin reads serve them: the whole name and the payment."""

    payment: int = Field(ge=0)


class FLSpielQuelleGruppe(BaseModel):
    """A slot fed by the group phase: the team finishing `platz` in `gruppe`."""

    # `type`, not the German `Art`: it names the object's shape, not anything in the competition.
    type: Literal["gruppe"]
    gruppe: FLGruppenNames
    platz: int = Field(gt=0)


class FLSpielQuelleSpiel(BaseModel):
    """A slot fed by an earlier fixture: the side that came out of match `spiel_nr` as `ausgang`."""

    type: Literal["spiel"]
    # A `spiel_nr`, never an ObjectId: an id would make the draw depend on which documents exist.
    spiel_nr: CustomSpielNr
    # `verlierer` is what a third-place play-off is fed by: the two losing semi-finals.
    ausgang: Literal["sieger", "verlierer"]


# Tagged rather than a bare union, so a reader picks a variant without inspecting which keys exist.
type FLSpielQuelle = Annotated[FLSpielQuelleGruppe | FLSpielQuelleSpiel, Field(discriminator="type")]


# No `sieger`: a stored one could contradict the counts.
class FLSpielElfmeterschiessen(BaseModel):
    """The penalty shoot-out that settled a level fixture: the side with more goals in it won."""

    team1: int = Field(ge=0)
    team2: int = Field(ge=0)

    @model_validator(mode="after")
    def an_elfmeterschiessen_names_a_winner(self) -> FLSpielElfmeterschiessen:
        """Refuse a level shoot-out: the one value this field could hold and still name nobody."""

        if self.team1 == self.team2:
            raise rule_refusal("elfmeterschiessen_without_winner", "a shoot-out ends with one side ahead")

        return self


class FLSpielElfmeterschiessenPayload(FLSpielElfmeterschiessen, BasePayload):
    """A shoot-out as a save sends it: a key beside the two counts is refused, never dropped."""

    # Its own model, since a model's configuration reaches none nested in it, and the stored one stays lenient for the
    # documents it reads.


# A fixture's two bookings: its venue and its referee.
type FLBookingResource = Literal["spielort", "schiedsrichter"]


# Private, so the variants name the faulted fixture once: a base no endpoint names publishes no
# OpenAPI component.
class _BracketFault(BaseModel):
    spiel_id: CustomObjectId
    spiel_nr: CustomSpielNr


class FLBracketFaultGruppe(_BracketFault):
    """One bracket slot whose `gruppe` reference names a placing its group's standing will not hand it, emptied by `tie_unresolved` alone."""

    reason: Literal["gruppe_too_small", "tie_unresolved"]
    gruppe: FLGruppenNames
    platz: int = Field(gt=0)


class FLBracketFaultWiring(_BracketFault):
    """One slot holding a reference the save refuses, which only a hand write stores; the slot is left as it stands."""

    reason: Literal["wiring"]


class FLBracketFaultSpiel(_BracketFault):
    """One fixture whose two references resolve to the same club; the fixture keeps its stored sides."""

    # It survives the write-path rule, which keys a source by identity, so two different sources
    # naming one club pass.

    reason: Literal["same_team"]


class FLBracketFaultOccupant(_BracketFault):
    """One fixture fielding a team from the day it left the season, or undated, with no recorded absence excusing it, left as it stands."""

    reason: Literal["departed_occupant"]
    side: FLSpielSide
    team_id: CustomObjectId
    team_name: str = Field(min_length=1)
    # Carried so the surface can name the route out: a withdrawal reported as a disqualification is
    # the untruth the neutral record exists to prevent.
    austritt_type: FLAustrittType
    # Both dates, so a reader sees the ordering that makes it a fault without opening a document.
    exited_since: CustomDateString
    spiel_date: CustomOptionalDateString


class FLBracketFaultSpieltag(_BracketFault):
    """A club standing more than once on one Spieltag, one entry per appearance."""

    # Never deduplicated, because which appearance to correct is a competition decision.

    reason: Literal["fielded_twice"]
    # Carried because it is what groups the entries: one clash is every appearance sharing this id
    # and a club, and the entries reach a reader as one flat list.
    spieltag_id: CustomObjectId
    side: FLSpielSide
    team_id: CustomObjectId
    team_name: str = Field(min_length=1)


class FLBracketFaultBooking(_BracketFault):
    """A fixture still to be played booked onto a retired venue or referee, left booked for a person to reactivate or replace."""

    reason: Literal["retired_booking"]
    booking: FLBookingResource
    booking_id: CustomObjectId
    name: str
    inactive_since: CustomDateString


class FLBracketFaultClash(_BracketFault):
    """A venue or referee claimed less than four hours from another fixture's claim, one entry per claim."""

    reason: Literal["double_booked"]
    # The faulted fixture's own season beside the other's: the read spans every season and `spiel_nr`
    # is unique within one, so a reader names the other season only where the two differ.
    saison_id: str
    booking: FLBookingResource
    name: str | None
    other_spiel_id: CustomObjectId
    other_saison_id: str
    other_spiel_nr: CustomSpielNr
    other_date: CustomDateString
    other_time: CustomTimeString


# Discriminated, not flattened: a flat model expresses a wiring fault carrying a `platz`.
type FLBracketFault = Annotated[
    FLBracketFaultGruppe
    | FLBracketFaultWiring
    | FLBracketFaultSpiel
    | FLBracketFaultOccupant
    | FLBracketFaultSpieltag
    | FLBracketFaultBooking
    | FLBracketFaultClash,
    Field(discriminator="reason"),
]


class FLSpielBooking(BaseModel):
    """The fields the clash rule reads off another fixture, apart from `FLSpiel` since that read spans every season."""

    spiel_nr: CustomSpielNr
    date: CustomDateString
    # Validated, not raw: `find_clash_refusal` splits this.
    time: CustomTimeString


class FLSpielSlotHolder(FLSpielBooking):
    """Any fixture's claim on a venue or a referee, read across every season."""

    id: CustomObjectId = Field(validation_alias="_id")
    # Unbounded, as a model echoing a stored id is: this read spans every
    # season, so one malformed id would answer 500 for a save in another.
    saison_id: str
    spielort: _SpielortBooking | None
    schiedsrichter: _SpielSchiedsrichterBooking | None


FLSpielSlotHolderListAdapter = TypeAdapter(list[FLSpielSlotHolder])


class FLSpielVoidedErgebnis(BasePayload):
    """A later fixture's stored result that a save deletes: its ground score, its shoot-out and a forfeit, each null where it held none."""

    # Beside the number: a caller matching a number against a list it read before the save can match the wrong one.
    spiel_id: CustomObjectId
    spiel_nr: CustomSpielNr
    voided_ergebnis: CustomErgebnisString | None
    voided_elfmeterschiessen: FLSpielElfmeterschiessen | None
    # Only ever a forfeit, a no-show or a match declared lost: `ausgefallen`, `annulliert` and `abgebrochen` name no
    # side, so a replaced occupant leaves each of them true and none of them is cleared.
    voided_sonderereignis: FLSonderereignis | None


# A fixture's admin note, bounded on the payload alone.
SPIEL_NOTE_MAX_LENGTH: Final = 4096


class FLPatchSpielDataPayload(BasePayload):
    # No `spiel_id`: the path names the match, the body describes the change (RFC 5789).

    sonderereignis: FLSonderereignis | None

    team1: FLSpielTeamFieldPayload | None
    team2: FLSpielTeamFieldPayload | None

    # Written wholesale with `$set`: a field the request omits is overwritten, so leaving these off
    # would erase a bracket's wiring on the first edit of anything else.
    team1_quelle: FLSpielQuelle | None
    team2_quelle: FLSpielQuelle | None

    # Required too, since the `$set` overwrites a field the request omits; the handler discards it unless the goals are
    # level and the fixture is a knockout's or its season's group phase plays shoot-outs.
    elfmeterschiessen: FLSpielElfmeterschiessenPayload | None

    date: CustomOptionalDateString
    time: CustomOptionalTimeString
    spielort: FLSpielortFieldPayload | None
    schiedsrichter: FLSpielSchiedsrichterFieldPayload | None

    # Required too, since the `$set` overwrites a field the request omits; a blank note is read as None, which is how a
    # note is removed.
    note: CustomOptionalString = Field(max_length=SPIEL_NOTE_MAX_LENGTH)

    # The `version` the editor was served, with no default: the save is refused once another write has raised it
    # (`version_stale`), a referee's decline emptying the slot among them.
    version: CustomVersion

    # A precondition like `version`: every later result the save deletes, by its value, as the dry run answered it and
    # the person confirmed. The write refuses where it would delete any other set (`voided_results_stale`), so the empty
    # default deletes nothing unasked.
    voided_ergebnisse: list[FLSpielVoidedErgebnis] = Field(default_factory=list)


# What the wholesale save writes: the payload's fields, its two preconditions apart. `version` reaches the write from the
# payload alone: the composed fixture carries the stored one, against which every save would pass.
SPIEL_PATCH_WRITTEN_FIELDS: Final = frozenset(FLPatchSpielDataPayload.model_fields) - {"version", "voided_ergebnisse"}


class FLSpielCommon(BaseReadModel):
    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")

    # `None` while the occupant is unknown: absence is modelled, never impersonated by a placeholder.
    team1: FLSpielTeamField | None
    team2: FLSpielTeamField | None

    # Null on a group fixture, and on any slot an admin took over by clearing it.
    team1_quelle: FLSpielQuelle | None
    team2_quelle: FLSpielQuelle | None

    date: CustomDateString | None
    time: CustomTimeString | None

    spielort: FLSpielortFieldPublic | None
    schiedsrichter: FLSpielSchiedsrichterFieldPublic | None

    ergebnis: CustomErgebnisString | None

    # Kept out of `ergebnis`: a third number in that string reads as malformed on every card.
    elfmeterschiessen: FLSpielElfmeterschiessen | None

    spieltag_id: CustomObjectId
    spiel_nr: CustomSpielNr

    sonderereignis: FLSonderereignis | None
    saison_phase: FLSaisonPhase
    saison_id: str = Field(min_length=SAISON_ID_LENGTH, max_length=SAISON_ID_LENGTH)

    # Public by decision, and a name typed into it outlives an erasure.
    note: str | None


class FLSpiel(FLSpielCommon, Anchored):
    """One fixture as the `spiele` collection stores it, the shape every write composes, holding no name, which a read joins."""

    # With the money: `$set` writes this model's dump, so a shape without it would erase `mietpreis` and `payment`.
    spielort: FLSpielortFieldRecord | None
    schiedsrichter: FLSpielSchiedsrichterFieldRecord | None
    version: int


# A function, never a decorator on `FLSpielJoined`, which pydantic would hand to the admin subclasses.
def _withheld_unless_agreed(block: Any) -> Any:
    """The block where the booked referee agreed to the Ansetzung as it stands, or where it names nobody; else `None`, never asked included."""

    if not isinstance(block, Mapping):
        return block

    # Required: only the join composes it, and a block without it is a read that skipped the gate.
    if "einsatz_confirmed" not in block:
        raise ValueError("a served referee block carries the join's acceptance verdict")

    if block.get("schiedsrichter_id") is None:
        return block

    # `is True`, never `is not False`: a verdict of any other value publishes nobody.
    return block if block["einsatz_confirmed"] is True else None


# A model rather than a default on the stored side, which would make every internal read of a raw
# document quietly assert that nobody is disqualified.
class FLSpielJoined(FLSpielCommon):
    """One fixture as the public reads serve it, each side with its club's standing in the season.

    The referee is served only once they accepted the fixture as it stands, or where the booking names nobody.
    """

    team1: FLSpielTeamFieldJoined | None
    team2: FLSpielTeamFieldJoined | None

    # Here and never on `FLSpielCommon`, whose stored child `FLSpiel` would write it onto the fixture at
    # the next save. Required: only the join composes it.
    ansetzung_confirmed: bool | None

    # Whether this is the match for third place, the one rule every reader and the podium read. Here and required too:
    # only the join composes it, and a stored shape carrying it would write it onto the fixture.
    for_third_place: bool

    # The acceptance gate ahead of the consent gate; `FLSpielJoinedAdmin`
    # re-declares the field plainly, which drops this validator there.
    schiedsrichter: Annotated[FLSpielSchiedsrichterFieldPublic | None, BeforeValidator(_withheld_unless_agreed)]


class FLSpielJoinedAdmin(FLSpielJoined):
    """The same fixture for the admin reads: the referee as booked, whole name and payment, and the venue's rent.

    `version` counts the fixture's writes; a save sending it back is refused once another write has raised it.
    """

    spielort: FLSpielortField | None
    schiedsrichter: FLSpielSchiedsrichterField | None
    version: int


class FLSpielJoinedInternal(FLSpielJoinedAdmin):
    """The fixture with each side's record behind its type; on no endpoint, so no response carries a club's reason for leaving."""

    team1: FLSpielTeamFieldJoinedInternal | None
    team2: FLSpielTeamFieldJoinedInternal | None


FLSpielListAdapter = TypeAdapter(list[FLSpiel])
FLSpielJoinedListAdapter = TypeAdapter(list[FLSpielJoined])
FLSpielJoinedInternalListAdapter = TypeAdapter(list[FLSpielJoinedInternal])


# One party a fixture's Ansetzung asks to confirm it: a side, or the booked referee.
class FLSpielbestaetigungPartyTeam(BaseModel):
    kind: Literal["team"]
    team_id: CustomObjectId


class FLSpielbestaetigungPartySchiedsrichter(BaseModel):
    kind: Literal["schiedsrichter"]
    schiedsrichter_id: CustomObjectId


FLSpielbestaetigungParty = Annotated[FLSpielbestaetigungPartyTeam | FLSpielbestaetigungPartySchiedsrichter, Field(discriminator="kind")]


class FLPatchSpielDataResponse(BaseReadModel):
    """The numbers of every fixture the save moved beyond its own edit, the results it destroyed, and the fixture's `version` after it.

    `advanced_to` numbers the fixtures the bracket resolution rewrote and `released_sides` those that gave up a side for
    this Spieltag; `voided_ergebnisse` is the set a save names back to delete those results.
    """

    advanced_to: list[CustomSpielNr]
    released_sides: list[CustomSpielNr]
    # Every later result among those fixtures the save deletes, each once, in their numbers' order.
    voided_ergebnisse: list[FLSpielVoidedErgebnis]
    version: int
