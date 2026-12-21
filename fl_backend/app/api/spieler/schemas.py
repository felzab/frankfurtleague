from typing import Literal, Self

from pydantic import BaseModel, Field, TypeAdapter, model_validator

from app.core.crud import Anchored
from app.shared.schemas.custom import CustomDateString, CustomNonEmptyString, CustomObjectId, CustomOptionalDateString, CustomVersion
from app.shared.schemas.einwilligung import FLEinwilligungEvidenceSet, FLSpielerTextVersions, cite_their_kind
from app.shared.schemas.kontakt import CustomKontaktName, CustomStoredAddress
from app.shared.schemas.literals import (
    FLEinwilligungScope,
    FLSaisonStatus,
    FLSpielerPosition,
    FLSpielerStufe,
)
from app.shared.schemas.responses import BasePayload, BaseReadModel

# Published beside the pattern as `max_length`, from which the generated inputs carry the bound the shirt fields type
# up to; a pattern alone publishes none.
KADER_NUMMER_MAX_LENGTH = 4
# `[0-9]`, never `\d`: Python's `\d` matches Unicode decimal digits where the frontend mirror's
# does not, and the two ends must accept and refuse the same shirt.
KADER_NUMMER_PATTERN = rf"^[0-9]{{1,{KADER_NUMMER_MAX_LENGTH}}}$"
# The shirts the league's contract allows.
KADER_NUMMER_MIN = 1
KADER_NUMMER_MAX = 30
KADER_NUMMER_RESERVE_KEEPER = 99

# Slugs rather than the German `position` and `stufe` store: a role also has a label and a badge
# Kuerzel, and a stored German word would be a third spelling for those two to drift from.
type FLSpielerRolle = Literal["kapitaen", "co_kapitaen"]


class FLEinwilligung(BaseModel):
    """What this person agreed may be published about them, its keys standing together so no scope lacks its confirmation."""

    scope: FLEinwilligungScope
    # The day its person gave and confirmed it, in one press: a record is born confirmed.
    confirmed_at: CustomDateString
    # A second consent under one record rather than a third `scope` member: publication and media
    # are independent answers, so withdrawing one leaves the other standing.
    media: bool
    # Each choice's evidence. Never null: a choice's evidence is set dotted, and MongoDB sets no field
    # under a null.
    evidence: FLEinwilligungEvidenceSet


class _SpielerPerson(BaseModel):
    """The person's own two fields, shared so no read of a player declares them differently."""

    first_name: CustomNonEmptyString
    last_name: str | None


class _SaisonSpielerWritable(BaseModel):
    """The squad-row block every junction echo repeats, beyond the ids and the retirement date each states itself."""

    team_id: CustomObjectId
    nummer: str | None
    position: FLSpielerPosition | None
    stufe: FLSpielerStufe | None
    # On the junction, not the person: a role is held within one team for one season. One field
    # rather than a flag per role, because two booleans can both be true.
    rolle: FLSpielerRolle | None


class FLSpielerPublic(_SpielerPerson, BaseReadModel):
    """One squad row as an anonymous visitor may read it: the surname an initial, and no `stufe` or consent record."""

    # An allow-list: every field is one this surface needs. Deriving it by subtracting what looks
    # sensitive puts each later addition to the document on the wire until somebody notices.

    # No record id: it outlives every season and team, so it would tie together each squad row of a
    # pupil whose name is withheld. The table keys its rows by their place.

    # Nullable: the mask answers `null` for a person whose record does not publish them, and a required forename would
    # answer 500 for the squad list over a withheld row.
    first_name: str | None

    nummer: str | None
    position: FLSpielerPosition | None
    # The captaincy the squad row holds, for the mark beside the name: null wherever the name is withheld, beside which
    # it would say who the nameless pupil is.
    rolle: FLSpielerRolle | None
    # Null wherever the photo is not everyone's to see, so beside a withheld name always.
    photo_id: CustomObjectId | None


class FLSpielerRecord(_SpielerPerson, Anchored):
    """The person as `spieler` stores it, with none of the squad row's fields."""

    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")

    # Every person carries the date of their own registration: an admission writes it, and the administrator's edit
    # requires it.
    birth_date: CustomDateString
    # No default: a default would let a row with no consent read back as though it had been asked.
    einwilligung: FLEinwilligung
    # Stored folded, as the sign-in folds it, since the seam joining a signed-in person to this row is an equality on the
    # stored value; required, since every erasure finds a person by address.
    email: CustomStoredAddress
    version: int

    @model_validator(mode="after")
    def _cites_a_pupils_wordings(self) -> Self:
        cite_their_kind(self.einwilligung.evidence, FLSpielerTextVersions)
        return self


FLSpielerListAdapter = TypeAdapter(list[FLSpielerPublic])


class FLSaisonSpielerRow(Anchored):
    """The junction document as it is stored: the declared shape only, validated against no read."""

    id: CustomObjectId = Field(validation_alias="_id", serialization_alias="id")

    spieler_id: CustomObjectId
    saison_id: str
    team_id: CustomObjectId
    is_nachnominiert: bool
    rolle: FLSpielerRolle | None
    stufe: FLSpielerStufe | None
    position: FLSpielerPosition | None
    # A string, never an int: squad numbers are worn, not counted, and "07" is a printed shirt.
    nummer: str | None
    # The day this squad row was retired, which is not the day the person left the league.
    inactive_since: CustomOptionalDateString
    # The day the league released this row for play, its Freigabe; null while it waits, and again on each admission.
    released_on: CustomOptionalDateString
    version: int


class FLSpielerAdminRow(BaseReadModel):
    """One squad row as the Spieler list shows it: the person's name and nothing else of them."""

    spieler_id: CustomObjectId
    first_name: CustomNonEmptyString
    last_name: str | None
    team_id: CustomObjectId
    # The name the club plays the season under; null for a row whose club no longer stands in the season, a replacement
    # having taken it out.
    team_name: str | None
    nummer: str | None
    stufe: FLSpielerStufe | None
    is_nachnominiert: bool
    inactive_since: CustomOptionalDateString
    released_on: CustomOptionalDateString
    # Judged within the row's own squad: two clubs' number 7 are two shirts.
    nummer_double: bool


class FLSpielerAdminListResponse(BaseReadModel):
    """One season's squad rows, every team's, live and ausgetragen alike, sorted by name."""

    spieler: list[FLSpielerAdminRow]


class FLSpielerAnswer(BaseReadModel):
    """What a pupil answered, as the administration reads it: the day and the two choices, never the evidence."""

    confirmed_at: CustomDateString
    scope: FLEinwilligungScope
    media: bool


class FLSpielerSaisonPerson(_SpielerPerson, BaseReadModel):
    """The person as the editor shows them: their own record, which outlives the season."""

    birth_date: CustomDateString
    # Read-only here: only the person's own writes grant it.
    einwilligung: FLSpielerAnswer
    email: str


class FLSpielerSaisonKader(_SaisonSpielerWritable, BaseReadModel):
    """The squad row the editor stands on, with the name its club plays the season under."""

    team_name: str | None
    is_nachnominiert: bool
    inactive_since: CustomOptionalDateString
    released_on: CustomOptionalDateString
    nummer_double: bool


class FLSpielerSaisonAdminResponse(BaseReadModel):
    """What the Spieler editor shows in one read: the person, their row of the season, and what its boxes may offer."""

    # The one count this page saves on, its two documents' added.
    version: int = Field(ge=0)
    person: FLSpielerSaisonPerson
    photo_id: CustomObjectId | None
    kader: FLSpielerSaisonKader
    # What the Stufe box may offer, beside a value the row already holds.
    allowed_stufen: list[FLSpielerStufe] = Field(min_length=1)
    # The roles another live row of the squad holds, which the save refuses.
    taken_rollen: list[FLSpielerRolle]
    # Whether the season has finished, which fixes the squad row and leaves the person's own facts open.
    saison_status: FLSaisonStatus


class FLKaderRow(BaseReadModel):
    """One squad row as its team's seat holder reads it, the surname whole and no address or telephone number."""

    # Declared from nothing rather than a public model unmasked, so the whole surname reaches no
    # base-tier model, and no address or telephone number reaches this one.
    spieler_id: CustomObjectId
    first_name: CustomNonEmptyString
    # Whole: the initial protects a pupil from strangers, never from their own team's representative.
    last_name: str | None
    # As stored: a read refusing a hand-edited number would answer 500 for the whole squad.
    nummer: str | None
    position: FLSpielerPosition | None
    stufe: FLSpielerStufe | None
    rolle: FLSpielerRolle | None
    is_nachnominiert: bool
    # Set, the row is ausgetragen and read-only to a representative: only the administrator brings it back.
    inactive_since: CustomOptionalDateString
    # Null while the league has not released the row, which keeps its pupil out of every line-up.
    released_on: CustomOptionalDateString
    # Composed on read and stored nowhere, so it cannot go stale beside the rows it compares.
    nummer_double: bool
    # The writes counted so far, which the editor's save sends back.
    version: int


class FLKaderRoom(BaseModel):
    """A squad's rows counted against `max_kader_size`, as the admission counts them, and that cap."""

    size: int
    cap: int


class FLKaderResponse(BaseReadModel):
    """A team's squad for one season, live and ausgetragen rows alike, with the Stufen the season's rules offer."""

    # What the editor may offer, the save refusing anything else a row was not already holding. At
    # least one, as the season's rules guarantee, so the document publishes what the season holds.
    allowed_stufen: list[FLSpielerStufe] = Field(min_length=1)
    kader_room: FLKaderRoom
    kader: list[FLKaderRow]


class FLKaderWaitingRow(BaseModel):
    """A pupil of a squad whose release the league still owes, as the team editor lists them."""

    spieler_id: CustomObjectId
    first_name: CustomNonEmptyString
    last_name: str | None
    stufe: FLSpielerStufe | None
    is_nachnominiert: bool


class _KaderRowFields(BasePayload):
    """What an edit may change on a squad row, `$set` wholesale, so no field takes a default a form that forgot it would write."""

    # No `team_id` and no `is_nachnominiert`: `extra="forbid"` refuses both, since no player moves between teams and no
    # edit sets or clears a Nachnominierung.

    # Tightened on the write side alone: a read model refusing a stored number would answer 500 for
    # the whole list over one row.
    nummer: str | None = Field(pattern=KADER_NUMMER_PATTERN, max_length=KADER_NUMMER_MAX_LENGTH)
    position: FLSpielerPosition | None
    stufe: FLSpielerStufe | None
    rolle: FLSpielerRolle | None


class FLPatchKaderRowPayload(_KaderRowFields):
    """A seat holder's edit of a squad row."""

    version: CustomVersion


class FLPatchSpielerSaisonPayload(_KaderRowFields):
    """The Spieler editor's one save: the person, and their squad row in the season the page stands under.

    Replaced wholesale, with no consent and no address, each being the person's own to change.
    """

    first_name: CustomKontaktName
    last_name: CustomKontaktName | None
    # Never null: every person carries the date of their own registration, and a save clearing it
    # would leave one whose age no page can read.
    birth_date: CustomDateString
    # The `version` the editor was served.
    version: CustomVersion


class FLSpielerSelfKaderRow(BaseModel):
    """One squad row as its own pupil reads it, with the name the club played that season under."""

    team_id: CustomObjectId
    # The season row's own name and never the club's current one: a
    # squad left two seasons ago is listed as it was played.
    team_name: str
    saison_id: str
    nummer: str | None
    position: FLSpielerPosition | None
    stufe: FLSpielerStufe | None
    rolle: FLSpielerRolle | None
    is_nachnominiert: bool
    inactive_since: CustomOptionalDateString
    released_on: CustomOptionalDateString
    # Their goals of the season as the Torschützen count them, for every club they played it for: their own figure,
    # whatever their consent withholds from the public list.
    tore: int = Field(ge=0)


class FLSpielerSelfPerson(_SpielerPerson):
    """One pupil record's stored data as its own person reads it: the whole surname and the birthdate, never masked."""

    spieler_id: CustomObjectId
    birth_date: CustomDateString
