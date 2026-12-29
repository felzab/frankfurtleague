"""What a team's own pages read, its Übersicht and its matches, and what the team editor reads."""

from typing import Literal

from pydantic import BaseModel, Field

from app.api.aufstellungen.schemas import FLAufstellungMarks
from app.api.invitations.schemas import FLTeamLinkState
from app.api.saisons.schemas import FLTeamPageSpiel
from app.api.schiedsrichter.schemas import FLScheinState
from app.api.spielbestaetigungen.schemas import FLSpielbestaetigungAppointment, FLSpielbestaetigungTeamState, FLSpielbestaetigungViewAnsetzung
from app.api.spieler.schemas import FLKaderWaitingRow
from app.api.teams.schemas import FLTeamGruppeOffer, FLTeamMembership, FLTeamRecord, FLTeamSaisonFacts, FLTeamSeat
from app.shared.schemas.custom import CustomDateString, CustomNonEmptyString, CustomObjectId
from app.shared.schemas.literals import FLConfirmationState, FLSpielerPosition, FLSpielerStufe, FLSpielSide, FLTrikotFarbe
from app.shared.schemas.responses import BaseReadModel

type FLTeamPanelSpielbestaetigungState = Literal["valid", "vorschlag", "expired", "declined"]


class FLTeamPanelKostenanteil(BaseModel):
    """The team's half of the fixture's rent and of its referee's fee, the fee's null while no referee is booked."""

    mietpreis: float
    payment: float | None


class FLTeamPanelSpielbestaetigung(BaseModel):
    """One date the league asked the team to confirm, while it still holds work for the team or waits on the league.

    An agreed date is no row here, and a declined one stays, with the team's own proposal, until the league adopts or
    discards it.
    """

    # The row the team's answer names.
    spielbestaetigung_id: CustomObjectId
    spiel_id: CustomObjectId
    ansetzung: FLSpielbestaetigungViewAnsetzung
    # Which side of the fixture the team plays.
    side: FLSpielSide
    state: FLTeamPanelSpielbestaetigungState
    deadline: CustomDateString
    # The span of the fixture's matchday, which bounds the day a proposal may name; null while the matchday holds none.
    spieltag_start: CustomDateString | None
    spieltag_end: CustomDateString | None
    # On `vorschlag` the other club's proposed date and hour, never which of its seats answered; on
    # `declined` the team's own; null otherwise.
    vorschlag: FLSpielbestaetigungAppointment | None
    # What an acceptance binds the team to beside its fixed sum; null on a fixture whose ground went since it was asked about.
    kostenanteil: FLTeamPanelKostenanteil | None


class FLTeamPanelAufstellung(BaseModel):
    """One coming fixture of the team holding a day and an hour, with its line-up's marks."""

    spiel_id: CustomObjectId
    ansetzung: FLSpielbestaetigungViewAnsetzung
    marks: FLAufstellungMarks


class FLTeamPanelRegistrierung(BaseModel):
    """One pending registration as the Übersicht names it: who waits, as what, and whether the team may admit them yet."""

    registrierung_id: CustomObjectId
    first_name: CustomNonEmptyString
    last_name: CustomNonEmptyString
    # The registration's own answers, null where the pupil left one open.
    position: FLSpielerPosition | None
    stufe: FLSpielerStufe | None
    # Whether the pupil answered their own link.
    admissible: bool


class FLTeamPanelSchiedsrichter(BaseModel):
    """One live referee tied to the team, as its card lists them."""

    schiedsrichter_id: CustomObjectId
    # The two names joined once the referee has confirmed; before then the address of the team's own entry.
    name: CustomNonEmptyString
    state: FLConfirmationState
    # The last day the referee can answer the team's own entry on; null once they have confirmed.
    deadline: CustomDateString | None
    # Judged on the read at the server's Berlin date, so no page compares the licence's day to a clock of its own.
    schein_state: FLScheinState


class FLTeamOverviewResponse(BaseReadModel):
    """A team's Übersicht in one read: the team's head, the work open for it, its three seats and its referees.

    The three lists of work are open work alone and carry no totals.
    """

    # The season row's own code and the club's full name, which the page's head shows.
    shorthand: CustomNonEmptyString
    full_name: CustomNonEmptyString
    logo_id: CustomObjectId | None
    spielbestaetigungen: list[FLTeamPanelSpielbestaetigung]
    aufstellungen: list[FLTeamPanelAufstellung]
    registrierungen: list[FLTeamPanelRegistrierung]
    # The last day of the season's ordinary registration, after which a pupil's entry is a Nachnominierung; null while
    # the season takes no registration.
    registrierung_ends_on: CustomDateString | None
    # One per person, an empty seat answered with no name: three, or two where the Trainer holds a second seat.
    seats: list[FLTeamSeat]
    # Every one the card shows, uncapped, in their listed name's order.
    schiedsrichter: list[FLTeamPanelSchiedsrichter]


class FLTeamPanelSpiel(FLTeamPageSpiel):
    """One of the team's matches as its own list shows it: the fixture and its matchday, and the two things that can be open on it."""

    # The state of the date the league asked the team to confirm, null where no row asks the team about the fixture as it stands.
    spielbestaetigung: FLSpielbestaetigungTeamState | None
    # Null for a fixture holding no day or no hour, or one decided, called off or fielding a club out by its day, each
    # owing no line-up.
    aufstellung: FLAufstellungMarks | None


class FLTeamSpieleResponse(BaseReadModel):
    """Every fixture of one team in one season, in the order the draw numbered them."""

    team_id: CustomObjectId
    saison_id: str
    spiele: list[FLTeamPanelSpiel]


class FLTeamSaisonAdminResponse(BaseReadModel):
    """What the team editor shows in one read: the club, its row of the season, and what each of its acts would meet."""

    # The one count this page saves on.
    version: int = Field(ge=0)
    team: FLTeamRecord
    logo_id: CustomObjectId | None
    saison: FLTeamSaisonFacts
    # Null for a club holding no row of the season.
    membership: FLTeamMembership | None
    gruppen: list[FLTeamGruppeOffer]
    # Whether the group's write would refuse a move, the club's fixtures being drawn.
    gruppe_locked: bool
    # The colours another row of the season holds, which the save refuses; this club's own stays open to it.
    taken_trikot_farben: list[FLTrikotFarbe]
    # The newest running or planned season the club stands in, which blocks retiring it.
    retire_blocked_by: str | None
    # Null with `membership`.
    link: FLTeamLinkState | None
    # The club's live squad rows of the season the league has not released, by name.
    kader_waiting: list[FLKaderWaitingRow]
