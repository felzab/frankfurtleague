"""
The action log's write side.

One act, one row, written by the act's own route inside the act's own transaction: `record_act` is the one writer of
the log, and nothing here reads it. A row names who acted and what they did, never a person's name or any address but
an administrator's and a grantee's, so nothing touches a row after the fact but the change or the erasure of such an
address.
"""

from contextvars import ContextVar
from typing import Final, Literal

from bson import ObjectId
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.core import clock
from app.core.collections import Collection
from app.core.crud import post_one_to_db, pull_one_from_db
from app.core.logging import trace_id_var
from app.core.readonly import ReadCollection

# Stands where an erased person's address stood in a record or a log row: fixed, so it singles nobody out. No `@`, so
# no address equals it. Published, since the Protokoll words it and its „Wer“ filter sends it back.
type FLErasedActorMarker = Literal["ERASED"]
ERASED_ACTOR_MARKER: Final[FLErasedActorMarker] = "ERASED"

# The folded address of the administrator this request acts for, bound on every admin route. `None` everywhere else, so
# a route binding no administrator cannot record as one.
actor_var: ContextVar[str | None] = ContextVar("actor", default=None)


# Every act the Protokoll holds, category.operation. Closed and published, so an act with no German word fails
# `tsc`. A `retention.*` member names what its pass took, so that noun is a word of the catalogue too.
type FLAction = Literal[
    "saison.created",
    "saison.changed",
    "saison.activated",
    "saison.gruppen_swapped",
    "saison.spielplan_created",
    # No write records it: kept so a stored row of the season's former redraw still reads.
    "saison.spielplan_recreated",
    "saison.spielplan_deleted",
    "saison.invitations_dispatched",
    "spieltag.changed",
    "spiel.changed",
    "spiel.ergebnis_changed",
    "spielbestaetigung.entered",
    "spielbestaetigung.vorschlag_discarded",
    "spielbestaetigung.vorschlag_adopted",
    "spielbestaetigung.answered",
    "spielbericht.saved",
    "aufstellung.saved",
    "team.entered",
    "team.changed",
    "team.retired",
    "team.reactivated",
    "team.austritt_entered",
    "team.seat_changed",
    "team.seat_objected",
    "team.seat_einwilligung_withdrawn",
    "team.replaced",
    "team.invitation_created",
    "team.invitation_withdrawn",
    "bewerbung.accepted",
    "bewerbung.declined",
    "bewerbung.seat_changed",
    "bewerbung.seat_objected",
    "bewerbung.seat_einwilligung_withdrawn",
    "registrierung.admitted",
    "registrierung.declined",
    "registrierung.einwilligung_withdrawn",
    "spieler.changed",
    "spieler.deregistered",
    "spieler.reactivated",
    "spieler.einwilligung_withdrawn",
    "schiedsrichter.created",
    "schiedsrichter.changed",
    "schiedsrichter.retired",
    "schiedsrichter.reactivated",
    "schiedsrichter.objected",
    "schiedsrichter.einwilligung_withdrawn",
    "spielort.created",
    "spielort.changed",
    "spielort.retired",
    "spielort.reactivated",
    "grant.added",
    "grant.removed",
    "grant.addition_withdrawn",
    "grant.handover_started",
    "grant.handover_withdrawn",
    "grant.handover_completed",
    "grant.address_change_started",
    "grant.address_switched",
    "ban.added",
    "ban.removed",
    "address_change.started",
    "address_change.discarded",
    "erasure.on_request",
    "erasure.own",
    "retention.bewerbungen",
    "retention.kontakte",
    "retention.spielbestaetigungen",
    "retention.spielberichte",
    "retention.registrierungen",
    "retention.schiedsrichter",
    "retention.spieler",
    "retention.address_changes",
    "retention.bans",
]

# The `category` of `FLAction`, the Protokoll's type filter.
type FLActionType = Literal[
    "saison",
    "spieltag",
    "spiel",
    "spielbestaetigung",
    "spielbericht",
    "aufstellung",
    "team",
    "bewerbung",
    "registrierung",
    "spieler",
    "schiedsrichter",
    "spielort",
    "grant",
    "ban",
    "address_change",
    "erasure",
    "retention",
]

# Who a row names where no administrator acted, none of them anybody's name or address. Published, since the Protokoll
# words each; `by` itself stays a string, an administrator's address being the other thing it holds.
type FLActorRole = Literal["kontakt", "schiedsrichter", "system", "person"]
ACT_BY_KONTAKT: Final[FLActorRole] = "kontakt"
ACT_BY_SCHIEDSRICHTER: Final[FLActorRole] = "schiedsrichter"
ACT_BY_SYSTEM: Final[FLActorRole] = "system"
ACT_BY_PERSON: Final[FLActorRole] = "person"


async def record_act(
    *,
    collection: AsyncCollection,
    action: FLAction,
    # An administrator's route leaves this out and is recorded under the address its request bound. Every other caller
    # states it, one of the four above or, on a holder's own change, the holder's folded address: a route binding no
    # administrator and naming nobody here raises inside its transaction rather than recording the wrong who.
    by: str | None = None,
    # The team's name at the act, beside `by=ACT_BY_KONTAKT`, so a search needs no join.
    team: str | None = None,
    record_id: ObjectId | None = None,
    # The season and the fixture the act was about, as data, so the Protokoll words them as every other screen does.
    saison_id: str | None = None,
    spiel_nr: int | None = None,
    # League data that is no season or fixture. A grant act's holds the grantee's folded address, an erasure's its typed
    # reference.
    label: str | None = None,
    # How many records a page of a pass took, or the other records an act took with its own.
    count: int | None = None,
    # Required: the act's own transaction, so a failed act leaves no row and a retried one leaves one.
    session: AsyncClientSession,
) -> None:
    """Append the one row of an act, inside its transaction."""

    # The target's own database handle, not an injected one, so an act needs no dependency of its own.
    await post_one_to_db(
        collection=collection.database[Collection.ACTION_LOG],
        document={
            # A BSON date, the key a TTL index expires on.
            "at": clock.now(),
            "by": by if by is not None else bound_administrator(),
            "team": team,
            "action": action,
            "record_id": record_id,
            "saison_id": saison_id,
            "spiel_nr": spiel_nr,
            "label": label,
            "count": count,
            # The one join to the edge line when an account is misused: stored, never served.
            "trace_id": trace_id_var.get(),
        },
        session=session,
    )


async def seat_team_name(saison_teams_collection: ReadCollection, *, team_id: ObjectId, saison_id: str, session: AsyncClientSession) -> str:
    """The `team` a contact seat's act records beside `ACT_BY_KONTAKT`: its club's name, off the season row its seat check found."""

    junction = await pull_one_from_db(
        collection=saison_teams_collection, db_filter={"team_id": team_id, "saison_id": saison_id}, projection=["name"], session=session
    )

    return str(junction["name"])


def bound_administrator() -> str:
    """The administrator this request acts for, read by the log and by every field storing who acted, so the two agree."""

    address = actor_var.get()
    if address is None:
        raise LookupError("a route binding no administrator names who acted")

    return address
