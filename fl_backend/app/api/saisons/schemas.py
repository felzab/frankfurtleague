from collections.abc import Mapping
from datetime import date, datetime, time
from typing import Annotated, Final, Literal, get_args

from pydantic import BaseModel, Field, TypeAdapter, ValidationInfo, computed_field, field_validator

from app.api.aufstellungen.schemas import FLAufstellungenPublic
from app.api.bewerbungen.schemas import FLBewerbungWindowState
from app.api.invitations.schemas import FLInvitationLinkRow
from app.api.spielberichte.schemas import FLSpielberichtPublic
from app.api.spiele.schemas import FLSpielJoined
from app.api.spieler.schemas import FLSpielerPublic, FLSpielerSelfKaderRow
from app.api.teams.schemas import (
    MAX_NUMBER_OF_GRUPPEN,
    FLAustritt,
    FLSaisonPoints,
    FLSaisonPointsElfmeterschiessen,
    FLSaisonTeamEntry,
    FLTabelleRow,
    FLTeamPageTeam,
)
from app.core import clock
from app.core.codes import Code
from app.core.crud import Anchored
from app.shared.schemas.bounds import KADER_SIZE_MAX, SAISON_ID_LENGTH
from app.shared.schemas.custom import CustomDateString, CustomObjectId, CustomTimeString, CustomVersion, refuse_reversed_span
from app.shared.schemas.literals import (
    FLGruppenNames,
    FLSaisonPhase,
    FLSaisonStatus,
    FLSonderereignis,
    FLSpielerStufe,
    FLTiebreakOrder,
    FLTrikotFarbe,
)
from app.shared.schemas.responses import BasePayload, BaseReadModel


class FLSaisonForfeitErgebnis(BaseModel):
    """What a fixture is awarded when one side does not appear, as both sides' goals rather than a margin.

    An award names a winner: the side that turned up scores more goals than the side the forfeit goes against.
    """

    sieger_tore: int = Field(ge=0)
    verlierer_tore: int = Field(ge=0)


# The three the fixture list is a function of. Named types because `FLSpielplanShape` carries the
# same three, and a bound spelled at two sites is a bound that drifts.
QualifiersPerGruppe = Annotated[int, Field(gt=0)]
# The season's capacity: a team enters only a group the season offers -- a prefix of the closed set
# -- and only while it has room.
NumberOfGruppen = Annotated[int, Field(gt=0, le=MAX_NUMBER_OF_GRUPPEN)]
# The floor stops a group phase generating no fixture at all. The ceiling keeps the widest season the two bounds admit,
# every group full and the bracket at its cap, inside one page of a season-scoped read.
MIN_TEAMS_PER_GRUPPE: Final = 2
MAX_TEAMS_PER_GRUPPE: Final = 8
TeamsPerGruppe = Annotated[int, Field(ge=MIN_TEAMS_PER_GRUPPE, le=MAX_TEAMS_PER_GRUPPE)]


class FLSaisonRules(BaseModel):
    points: FLSaisonPoints
    # No default on the qualifiers: one would make the number a constant chosen here.
    qualifiers_per_gruppe: QualifiersPerGruppe

    number_of_gruppen: NumberOfGruppen
    teams_per_gruppe: TeamsPerGruppe

    # Which figure separates two clubs level on points. No default: one would make the order a constant chosen here.
    tiebreak_order: FLTiebreakOrder

    # A ceiling on one team's squad for one season, enforced at the squad write rather than here.
    max_kader_size: int = Field(gt=0, le=KADER_SIZE_MAX)

    forfeit_ergebnis: FLSaisonForfeitErgebnis

    # No validator holds `saison_spieler` to this: it bounds what the form offers, so narrowing it
    # cannot invalidate a season already played.
    allowed_stufen: list[FLSpielerStufe] = Field(min_length=1)


class FLSaisonSpielplan(BaseModel):
    """The day the draw last wrote the season's Spielplan, stored without counts, which a stored copy would let drift from the rows."""

    generated_at: CustomDateString


class FLSaisonBewerbung(BaseModel):
    """When the league accepts applications for this season: while today lies between `start` and `end`, both included.

    `open` pauses the form alone, its dates untouched and the applications already received staying in triage.
    """

    open: bool
    start: CustomDateString
    end: CustomDateString


class FLSaisonBewerbungPayload(FLSaisonBewerbung):
    """The application window as a season write sends it, judged apart from the season's own span: it may open before the season does."""

    # At the window's `end`, which a field validator here places on that date, the box a reversed window is repaired on.
    @field_validator("end")
    @classmethod
    def the_bewerbung_window_ends_after_it_opens(cls, end: str, info: ValidationInfo) -> str:
        if "start" in info.data:
            refuse_reversed_span(start=info.data["start"], end=end, kind="bewerbung_window_ends_before_start")

        return end


# Its own model rather than an alias of `FLSaisonBewerbung` above: the two windows are two decisions an administrator
# takes apart.
class FLSaisonRegistrierung(BaseModel):
    """When a pupil's entry is an ordinary one: from the season's activation to `end`, which falls before the season's start.

    Past `end` the link runs on until the season ends and an entry is a Nachnominierung; `open` pauses the link alone.
    """

    open: bool
    end: CustomDateString


# Private, so the read model and both payloads state these fields once, and the base itself
# publishes no OpenAPI component.
class _SaisonSpan(BaseModel):
    # No span check at this level: `refuse_reversed_span` is payload-only, and a read refusing a
    # stored reversal would hide the row from the edit that repairs it.
    start_date: CustomDateString
    end_date: CustomDateString


class _SaisonWritable(_SaisonSpan):
    rules: FLSaisonRules
    # No default, so the payloads have none: `PATCH` replaces the season wholesale, and an omitted
    # key would close the application window as an edit nobody asked for.
    bewerbung: FLSaisonBewerbung | None
    # No default either: an omitted key would shut the second window the same way.
    registrierung: FLSaisonRegistrierung | None


class _SaisonSpanPayload(_SaisonSpan, BasePayload):
    # Field validators at the end each rule judges, since a model validator's refusal sits where no box answers, reading the
    # start off `info.data`, where a start that failed is absent and its own refusal answers.
    @field_validator("end_date")
    @classmethod
    def the_saison_ends_after_it_starts(cls, end_date: str, info: ValidationInfo) -> str:
        """Judged on every edit, a `past` season's included, since its end date stays editable so a mistyped one can be repaired."""

        if "start_date" in info.data:
            refuse_reversed_span(start=info.data["start_date"], end=end_date, kind="saison_ends_before_start")

        return end_date


class _SaisonPayload(_SaisonSpanPayload, _SaisonWritable):
    # The window's own payload, which judges its span at its `end`.
    bewerbung: FLSaisonBewerbungPayload | None


class _SaisonStored(_SaisonWritable):
    # Its year in exactly `SAISON_ID_LENGTH` ASCII digits, since sums of it are compared as strings, by `[0-9]` and never
    # `\d`, which matches Arabic-Indic and fullwidth digits too.
    id: str = Field(validation_alias="_id", serialization_alias="id", pattern=f"^[0-9]{{{SAISON_ID_LENGTH}}}$")

    status: FLSaisonStatus

    version: int


class FLSaison(_SaisonStored, BaseReadModel):
    """A season as a read serves it, its stored fields alone."""


class FLSaisonRecord(_SaisonStored, Anchored):
    """A season as `saisons` stores it."""

    # Defaulted: the season's creation writes no key, the draw being what writes it.
    spielplan: FLSaisonSpielplan | None = None


class _SaisonAdminStates(FLSaison):
    # Derived per read by the predicate every start lock reads, so a control closed on it closes exactly what the
    # endpoint refuses.
    begun: bool
    # Derived per read over the season's Finale by the one rule every podium read uses.
    decided: bool


class FLSaisonAdmin(_SaisonAdminStates):
    """The season as its editor reads it, with whether it has started, whether a fixture of it has taken place and whether it is decided."""

    # Derived per read over every fixture of the season: true, the start date is fixed, so the field closes exactly where
    # the edit refuses.
    taken_place: bool


class FLSaisonAdminListed(_SaisonAdminStates):
    """One season as the admin list shows it: whether it has started and is decided, and how many clubs and matches it holds."""

    # Counted per read off `saison_teams`, never stored: every row, a club that left included, since a team never leaves
    # a season and the season's Teams page lists it with its Austritt.
    count_teams: int = Field(ge=0)
    # Counted per read off `spiele`, never stored.
    count_spiele: int = Field(ge=0)


# The league's first season, the id a create mints where no season is stored. A literal because it is a fact about
# this league's own history.
FIRST_SAISON_YEAR: Final = 2026


# The rules a league's first season starts from, where no season holds any to carry on: an editable starting value
# and no hardcoded scoring, since the table always reads the season's stored rules.
FIRST_SAISON_RULES: Final = FLSaisonRules(
    points=FLSaisonPointsElfmeterschiessen(
        kind="elfmeterschiessen", win_points=3, elfmeterschiessen_win_points=2, elfmeterschiessen_loss_points=1, loss_points=0
    ),
    qualifiers_per_gruppe=2,
    number_of_gruppen=2,
    teams_per_gruppe=5,
    tiebreak_order="direkter_vergleich",
    max_kader_size=30,
    forfeit_ergebnis=FLSaisonForfeitErgebnis(sieger_tore=3, verlierer_tore=0),
    allowed_stufen=list(get_args(FLSpielerStufe.__value__)),
)


# The season's two days alone, the server naming the next season and giving it the newest season's rules, so no typed
# year names one out of turn.
class FLPostSaisonPayload(_SaisonSpanPayload):
    pass


# The patch shape is `_SaisonPayload`, and stays a name of its own: a private base publishes no
# OpenAPI component, and the generated client names the patch's body by it.
class FLPatchSaisonPayload(_SaisonPayload):
    version: CustomVersion


class FLSwapGruppenPayload(BasePayload):
    """The two clubs a group swap exchanges, in either order.

    Neither side carries a `gruppe`: reading one from the payload would let a stale form write a
    group nobody stands in.
    """

    team1_id: CustomObjectId
    team2_id: CustomObjectId


# What the swap judges each stored group by before it writes either club's.
FLGruppenNamesAdapter: Final = TypeAdapter(FLGruppenNames)


class FLSaisonAdminTeam(BaseReadModel):
    """One club's row of the season as the season editor lists it."""

    team_id: CustomObjectId
    name: str
    shorthand: str
    gruppe: FLGruppenNames
    austritt: FLAustritt | None
    trikot_farbe: FLTrikotFarbe | None


class FLSaisonAdminIncomingTeam(BaseReadModel):
    """A club a replacement may bring into the season: one still in the league that holds no row of it and no open application of it names."""

    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")
    name: str
    shorthand: str


class FLSaisonAdminIncomingBewerbung(BaseReadModel):
    """A complete application of the season a replacement may accept into the place it hands over."""

    id: CustomObjectId
    # What the replacement sends back, as its acceptance would.
    version: int
    # The school as submitted, or the picked club's own name.
    name: str
    # The code of the club it picked or its new school's name matches; null where no club matches, and the replacement gives one.
    shorthand: str | None
    wunschfarbe: FLTrikotFarbe


class FLSaisonsAdminRefusals(BaseReadModel):
    """Why the list's act would be refused if pressed now, by its write's own judgement; null where it takes it."""

    create: Code | None


class FLSaisonsAdminListResponse(BaseReadModel):
    """Every season, with the id the next create mints and why a create would be refused now."""

    saisons: list[FLSaisonAdminListed]
    next_saison_id: str = Field(min_length=SAISON_ID_LENGTH, max_length=SAISON_ID_LENGTH)
    refusals: FLSaisonsAdminRefusals


class FLSaisonFrameEntry(BaseReadModel):
    """One season as a frame's season button lists it: its id, its span and its status."""

    id: str = Field(validation_alias="_id", serialization_alias="id")
    start_date: CustomDateString
    end_date: CustomDateString
    status: FLSaisonStatus


# What every season button's read projects of a season beside its id, and the order it lists them in, the newest
# first: the public frame's and each person's own list alike, so no two buttons order one league's seasons apart.
SAISON_FRAME_FIELDS: Final = ("start_date", "end_date", "status")
SAISON_FRAME_ORDER: Final[Mapping[str, int]] = {"_id": -1}


class FLSaisonFrameResponse(BaseReadModel):
    """Every season, a planned one included, the newest first, and the one the site is on.

    `active_saison_id` is null for a league no season has been activated in; a season stays active, finished or not,
    until the next is activated.
    """

    saisons: list[FLSaisonFrameEntry]
    active_saison_id: str | None


class FLOwnSaisonsResponse(BaseReadModel):
    """The seasons a signed-in person holds a row in, the newest first, which their own frame's season button offers."""

    saisons: list[FLSaisonFrameEntry]


class FLSpielplanShape(BaseReadModel):
    """The three rules a season's fixture list is a function of, as one combination the season's other rules admit."""

    number_of_gruppen: NumberOfGruppen
    teams_per_gruppe: TeamsPerGruppe
    qualifiers_per_gruppe: QualifiersPerGruppe


class FLSaisonActRefusals(BaseReadModel):
    """Why each of the editor's season acts would be refused if pressed now, judged by its write's own rules; null where it takes it.

    `activate` and `undraw` are their writes' whole judgement, and `create` the draw's judgement of the stored rules
    over the clubs entered.
    """

    activate: Code | None
    create: Code | None
    undraw: Code | None


class FLSaisonDrawn(BaseReadModel):
    """A season's Spielplan as every write judges it: the matchdays and fixtures it holds, counted per read, and the draw's day."""

    spieltage: int = Field(ge=0)
    spiele: int = Field(ge=0)
    generated_at: CustomDateString


class FLSaisonAdminResponse(BaseReadModel):
    """What the season editor shows, in one read: its season, clubs, shapes and matchdays, its acts' states and its registration links.

    `shapes` is every shape the season's other rules admit, which its rules form offers;
    `spielplan` is the Spielplan the season holds, `null` while it holds no fixture; `invitations`
    holds one row per club, in `teams`' order.
    """

    saison: FLSaisonAdmin
    teams: list[FLSaisonAdminTeam]
    incoming_teams: list[FLSaisonAdminIncomingTeam]
    incoming_bewerbungen: list[FLSaisonAdminIncomingBewerbung]
    shapes: list[FLSpielplanShape]
    spielplan: FLSaisonDrawn | None
    refusals: FLSaisonActRefusals
    invitations: list[FLInvitationLinkRow]


class FLTeamPageSpiel(FLSpielJoined):
    """One of a club's matches with its matchday's `position` and its phase's count of matchdays, which the page names the matchday by."""

    spieltag_position: int = Field(ge=1)
    count_spieltage_in_phase: int = Field(ge=1)
    version: int


class FLTeamPageResponse(BaseReadModel):
    """One club's page in one season: the club, its row of the Tabelle, its matches and its squad.

    `standing` is null for a club no group of the Tabelle lists, one that left the league; `spiele` are in the order the
    draw numbered them, each with its matchday's `position`; the squad is the base tier's, names withheld where the
    pupil's consent does not publish them.
    """

    team: FLTeamPageTeam
    standing: FLTabelleRow | None
    spiele: list[FLTeamPageSpiel]
    kader: list[FLSpielerPublic]


class FLSpielerSaisonSelfSpiel(FLTeamPageSpiel):
    """One of the pupil's matches, with their own place in the line-up that names them or their club's."""

    # True where the stored line-up starts them, false where it benches them, and null where it does not name them or
    # the club has stored none.
    starts: bool | None


class FLSpielerSaisonSelfResponse(BaseReadModel):
    """A pupil's own season: where they play, their goals, and their matches."""

    saison_id: str
    # Their squad row of this season, a deregistered one included; null where they hold none.
    kader: FLSpielerSelfKaderRow | None
    # Empty where they hold no squad row of this season.
    spiele: list[FLSpielerSaisonSelfSpiel]


class FLSpielSideStanding(BaseReadModel):
    """Where one side of a group match stands in the Tabelle: its group, and its `platz`, null while it holds none."""

    gruppe: FLGruppenNames
    platz: int | None = Field(gt=0)


class FLSpielSideStandings(BaseReadModel):
    """Each side's place in the Tabelle on a group match.

    Null on a knockout match, whose round is the match's own phase, and for a side the groups do not list.
    """

    team1: FLSpielSideStanding | None
    team2: FLSpielSideStanding | None


class FLSpielPageResponse(BaseReadModel):
    """One match as its page and its pop-up show it.

    The match, its matchday's `position` and its phase's count of matchdays, which together name the matchday, where
    each side stands, each side's line-up, what the public may read of its report, null where none is stored, and its
    pictures' ids in upload order.
    """

    spiel: FLSpielJoined
    spieltag_position: int = Field(ge=1)
    count_spieltage_in_phase: int = Field(ge=1)
    standings: FLSpielSideStandings
    # Beside the report and never inside it: a line-up is the club's own, stored days before any report.
    aufstellungen: FLAufstellungenPublic
    bericht: FLSpielberichtPublic | None
    photo_ids: list[CustomObjectId]


class FLLandingSide(BaseReadModel):
    """A club on the landing's opening match or on a season's podium, under the name and shorthand it plays the season under."""

    name: str
    shorthand: str


class FLLandingOpeningSpiel(BaseReadModel):
    """The season's opening match: when it is set to start, in Berlin wall time, its two sides and its Spieltag's `position`.

    A side is null while its slot is empty, as a match's own sides are.
    """

    date: CustomDateString
    time: CustomTimeString | None
    spieltag_position: int = Field(ge=1)
    team1: FLLandingSide | None
    team2: FLLandingSide | None
    # What befell the match, so the line draws it as every match block does.
    sonderereignis: FLSonderereignis | None

    # Derived from `date` and `time` rather than stored beside them, so the instant can never name another minute.
    @computed_field
    @property
    def anpfiff_at(self) -> datetime | None:
        """Its kick-off as an instant, which the countdown counts to.

        Null where it holds no time, and the countdown then counts to the season's start.
        """

        return None if self.time is None else clock.german_instant(self.date, self.time)


def saison_start(start_date: str) -> datetime:
    """The instant a season starts: 00:00 in Berlin on its `start_date`, a minute every day holds, with that day's offset."""

    return datetime.combine(date.fromisoformat(start_date), time(), tzinfo=clock.GERMANY)


# Places one to four by position, each its club, or null where the place is vacant: its club had left the season by then,
# or the match for third place named nobody.
FLPodium = tuple[FLLandingSide | None, FLLandingSide | None, FLLandingSide | None, FLLandingSide | None]


class FLLandingCounts(BaseReadModel):
    """The league's four figures over every season but a planned one, counted on every read and never stored.

    `count_saisons` is those seasons; `count_schulen` the clubs that took part in any of them, each counted once;
    `count_spiele` every match of any phase the Tabelle would count, one carrying an `ergebnis`, a forfeit among them;
    `count_tore` both sides' goals summed over the same matches, a forfeit's awarded goals among them, a shoot-out's never.
    """

    count_saisons: int = Field(ge=0)
    count_schulen: int = Field(ge=0)
    count_spiele: int = Field(ge=0)
    count_tore: int = Field(ge=0)


class FLStagesBewerbung(BaseReadModel):
    """The season's application window and where it stands today.

    `start` is a promise on `upcoming` alone: a paused window and one past its end both read `closed`.
    """

    start: CustomDateString
    end: CustomDateString
    state: FLBewerbungWindowState


class FLStagesSpieltag(BaseReadModel):
    """One matchday as a stage, with none of its matches: `done` once nothing of it is left to play."""

    id: CustomObjectId
    saison_phase: FLSaisonPhase
    position: int = Field(ge=1)
    start: CustomDateString | None
    end: CustomDateString | None
    state: Literal["done", "now", "coming"]


class FLStageNow(BaseReadModel):
    """The stage the season stands at, `spieltag` being the matchday whose `state` is `now`, and whether it runs today.

    `running` is true only while the day lies inside the stage's own dates, and never on a paused window.
    """

    stage: Literal["bewerbung", "teams", "registrierung", "spieltag"]
    running: bool


class FLSaisonStagesResponse(BaseReadModel):
    """One season as its stages, with no match but its opening one, and until its activation with none of its draw.

    `opening_spiel` is the one the landing serves, null while no group match is dated and until the activation, as
    `drawn_on` and every matchday are; `now` is null once nothing is left to play, and `podium` until the season is
    decided.
    """

    bewerbung: FLStagesBewerbung | None
    drawn_on: CustomDateString | None
    registrierung_ends_on: CustomDateString | None
    starts_at: datetime
    opening_spiel: FLLandingOpeningSpiel | None
    spieltage: list[FLStagesSpieltag]
    now: FLStageNow | None
    podium: FLPodium | None


class _FLLandingSaisonFacts(BaseReadModel):
    """What the landing shows of the season the site is on in every state: `starts_at` is 00:00 in Berlin on its `start_date`.

    Its scoring and its forfeit award are the rules the landing states as the league's.
    """

    id: str
    starts_at: datetime
    teams: list[FLSaisonTeamEntry]
    points: FLSaisonPoints
    forfeit_ergebnis: FLSaisonForfeitErgebnis


class FLLandingBeforeStart(_FLLandingSaisonFacts):
    """Until the countdown's instant: its opening match, the earliest dated group match, null while none is.

    That instant is the opening match's `anpfiff_at`, and `starts_at` where none stands.
    """

    state: Literal["before_start"]
    opening_spiel: FLLandingOpeningSpiel | None


class FLLandingRunning(_FLLandingSaisonFacts):
    """From the countdown's instant: two matches where the season has two, each side nearest first.

    A latest result and a next match where both exist, else two of the side that has them.
    """

    state: Literal["running"]
    recent: list[FLSpielJoined]
    upcoming: list[FLSpielJoined]


class FLLandingDecided(_FLLandingSaisonFacts):
    """Once the final has its winner and nothing of the Finale is left to play: places one to four in their order."""

    state: Literal["decided"]
    podium: FLPodium


# One member per state, so a state is served with exactly the facts it shows and a reader narrowing on `state` is handed
# them typed, rather than checking at run time for a field the flat shape left nullable in every state.
FLLandingSaison = Annotated[FLLandingBeforeStart | FLLandingRunning | FLLandingDecided, Field(discriminator="state")]


class FLBewerbungWindow(BaseReadModel):
    """The application window open today, by the one rule the submission refuses on: the season it is for and its last day.

    Beside them the season's start and its registration's end, as its stages serve them, which an applying school plans by.
    """

    saison_id: str
    end: CustomDateString
    starts_at: datetime
    registrierung_ends_on: CustomDateString | None


class FLLandingResponse(BaseReadModel):
    """The landing's facts: the season the site is on, null for a league that has none, an open window, and the league's figures."""

    saison: FLLandingSaison | None
    bewerbung_window: FLBewerbungWindow | None
    # The day the next window opens, by the judgement the form's page serves as `upcoming`.
    bewerbung_opens_on: CustomDateString | None
    counts: FLLandingCounts
