from enum import StrEnum
from typing import Final


class Collection(StrEnum):
    """One declaration of what this database holds, a `StrEnum` so a test iterating it catches a collection some readers miss."""

    #: The `_id` is the season string every `saison_id` elsewhere references.
    SAISONS = "saisons"
    SAISON_TEAMS = "saison_teams"
    SAISON_SPIELER = "saison_spieler"
    #: The consistency boundary is the season.
    SPIELE = "spiele"
    #: Named blocks of a season's fixtures, though the name itself is derived.
    SPIELTAGE = "spieltage"
    TEAMS = "teams"
    SPIELER = "spieler"
    SPIELORTE = "spielorte"
    SCHIEDSRICHTER = "schiedsrichter"
    BEWERBUNGEN = "bewerbungen"
    ACTION_LOG = "action_log"
    BAN_LIST = "ban_list"
    INVITATIONS = "invitations"
    #: Erased by its own clocks, by the admission, which writes the person and the squad row in the transaction that
    #: deletes it, and by the erasure of its address.
    REGISTRIERUNGEN = "registrierungen"
    GRANTS = "grants"
    #: Held true against nothing: no fixture write reaches it, and a move is reconciled by the next sweep pass closing the row.
    SPIELBESTAETIGUNGEN = "spielbestaetigungen"
    #: The referee's proposed result, scorers, cards and remarks, which the fixture's result never reads.
    SPIELBERICHTE = "spielberichte"
    #: Created by the club's first save, one per club per fixture, and removed with the season's draw.
    AUFSTELLUNGEN = "aufstellungen"
    #: Ended, a change keeps no address but a sign-in account's carry still owed, its links answering how it ended until
    #: its TTL index removes it.
    ADDRESS_CHANGES = "address_changes"
    #: Each row is written in the transaction of the write owing it, and a settled row says what became of its message
    #: until its TTL index removes it.
    OUTBOX = "outbox"
    #: One mailbox a public form named, under its SHA-256 and never its address: a press writes it in its transaction, so
    #: that mailbox's presses run one after another, and its TTL index removes it once they stop.
    MAILBOX_ANCHORS = "mailbox_anchors"
    #: The bytes themselves, so an erasure deletes a photo in its own transaction and a snapshot holds every picture.
    PICTURES = "pictures"


# The collections a person edits through a form, one member per line: every update of what a form of one shows and
# saves raises its `version`.
EDITED_COLLECTIONS: Final[frozenset[Collection]] = frozenset(
    {
        Collection.SPIELE,
        Collection.SPIELBERICHTE,
        Collection.AUFSTELLUNGEN,
        Collection.SAISONS,
        Collection.SAISON_TEAMS,
        Collection.SPIELTAGE,
        Collection.TEAMS,
        Collection.SCHIEDSRICHTER,
        Collection.SPIELER,
        Collection.SAISON_SPIELER,
        Collection.SPIELORTE,
        Collection.BEWERBUNGEN,
    }
)
