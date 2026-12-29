from collections.abc import Iterable, Mapping
from datetime import datetime
from http import HTTPStatus
from typing import Any

from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.bewerbungen.services import (
    compose_acceptance_seats,
    compose_new_team,
    find_acceptance_code_refusal,
    find_already_entered_refusal,
    find_triage_refusal,
    find_unconfirmed_kontakte_refusal,
    outbox_key,
    parse_new_team,
    people_with_address,
)
from app.api.outbox.schemas import FLBewerbungZusageData, FLOutboxTeam
from app.api.outbox.services import OwedMail, enqueue_mails
from app.api.saisons.schemas import FLSaisonRules
from app.api.spiele.schemas import FLSpielListAdapter
from app.api.teams.schemas import FLTabelle, FLTeamListAdapter
from app.api.teams.services import (
    ZERO_STATISTIK,
    build_statistik_by_team,
    build_team_pipeline,
    build_team_spiele_filter,
    compose_saison_team,
    find_entry_refusal,
    find_entry_saison_refusal,
    find_gruppe_move_refusal,
    find_team_entry_refusal,
)
from app.api.teams.tabelle import build_tabelle
from app.core.codes import Code
from app.core.concurrency import concurrently
from app.core.crud import (
    GERMAN_CASELESS_COLLATION,
    GERMAN_COLLATION,
    aggregate_many_from_db,
    anchor_in_db,
    insert_live,
    is_held_elsewhere,
    patch_many_in_db,
    patch_one_in_db,
    post_one_to_db,
    pull_and_anchor_one_in_db,
    pull_many_from_db,
    pull_one_from_db,
    pull_whole_from_db,
    refuse,
    refuse_faults,
)
from app.core.exceptions import FieldFault, FieldPath
from app.core.readonly import ReadCollection
from app.core.recording import record_act
from app.shared.schemas.bounds import LIST_LIMIT_DEFAULT
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.literals import FLGruppenNames, FLTrikotFarbe


async def find_taken_trikot_farbe_refusal(
    *,
    saison_teams_collection: AsyncCollection,
    saison_id: str,
    trikot_farbe: FLTrikotFarbe | None,
    # The row the write saves, whose own colour is no other's; `None` for an entry.
    own_id: Any,
    # Required: the count must read inside the caller's transaction, whose season anchor closes the race, so forgetting
    # the session has to be a TypeError at the call.
    session: AsyncClientSession,
) -> FieldFault | None:
    """`trikot_farbe_taken` on the colour: another row of the season holds it, one that left included, until a replacement frees it."""

    if trikot_farbe is None:
        return None

    # A lookup is a read, so two writes naming one colour pass unless they meet in one write set: every caller anchors the
    # season in this transaction, before the lookup or after it.
    other_rows = {} if own_id is None else {"_id": {"$ne": own_id}}
    held = await saison_teams_collection.find_one(
        {"saison_id": saison_id, "trikot_farbe": trikot_farbe, **other_rows}, projection={"_id": 1}, session=session
    )
    if held is None:
        return None

    return FieldFault(path=("trikot_farbe",), code=Code.TRIKOT_FARBE_TAKEN, status=HTTPStatus.CONFLICT)


async def find_taken_shorthand_refusal(
    *, teams_collection: AsyncCollection, shorthand: str, own_id: Any, session: AsyncClientSession
) -> FieldFault | None:
    """`duplicate_key` on the shorthand another club holds, a retired one included, ahead of the index, which answers only a race."""

    if not await is_held_elsewhere(collection=teams_collection, key="shorthand", value=shorthand, own_id=own_id, session=session):
        return None

    return FieldFault(path=("shorthand",), code=Code.DUPLICATE_KEY, status=HTTPStatus.CONFLICT)


async def find_taken_team_name_refusal(
    *, teams_collection: AsyncCollection, name: str, own_id: Any, session: AsyncClientSession
) -> FieldFault | None:
    """`duplicate_key` on the name another club bears, its capitals aside and a retired one included, ahead of the index."""

    if not await is_held_elsewhere(
        collection=teams_collection, key="name", value=name, own_id=own_id, session=session, collation=GERMAN_CASELESS_COLLATION
    ):
        return None

    return FieldFault(path=("name",), code=Code.DUPLICATE_KEY, status=HTTPStatus.CONFLICT)


async def pull_team_named(
    *, teams_collection: ReadCollection, name: str, session: AsyncClientSession | None = None
) -> Mapping[str, Any] | None:
    """The club bearing this name, its capitals aside and a retired one included, as the name's unique index matches it; `None` for none."""

    return await teams_collection.find_one(
        {"name": name}, projection=["shorthand", "inactive_since"], collation=GERMAN_CASELESS_COLLATION, session=session
    )


async def pull_held_clubs(rows: Iterable[Mapping[str, Any]], *, teams_collection: ReadCollection) -> dict[Any, Mapping[str, Any]]:
    """By application, the club an open new school's name names, its `_id` and its code, which its acceptance takes rather than founds."""

    schools = [row for row in rows if row.get("team_id") is None and row.get("schule") is not None]
    held = await concurrently(*(pull_team_named(teams_collection=teams_collection, name=str(row["schule"]["team_name"])) for row in schools))

    return {row["_id"]: team for row, team in zip(schools, held, strict=True) if team is not None}


async def pull_held_codes(rows: Iterable[Mapping[str, Any]], *, teams_collection: ReadCollection) -> dict[Any, str]:
    """By application, the code of the club an open new school's name names, which its acceptance keeps rather than sets."""

    return {
        bewerbung_id: str(team["shorthand"]) for bewerbung_id, team in (await pull_held_clubs(rows, teams_collection=teams_collection)).items()
    }


# What a returning school's acceptance leaves as its club holds them: the name and the code, which the school returns
# under, and the blurb, which is the club's own.
_CLUB_OWN_FIELDS = frozenset({"name", "shorthand", "description"})


async def revive_the_club_named(*, teams_collection: AsyncCollection, schule: Mapping[str, Any], session: AsyncClientSession) -> Any | None:
    """The id of the club a new school's name names, brought back where retired with its history and the school's details; else `None`."""

    held = await pull_team_named(teams_collection=teams_collection, name=str(schule["team_name"]), session=session)
    if held is None:
        return None
    # A live club is one the league holds today, whose details its own editor keeps.
    if held["inactive_since"] is None:
        return held["_id"]

    # Judged as a new school's club is, so details that make no club are refused rather than stored on this one.
    school = parse_new_team(composed_team=compose_new_team(schule=schule, shorthand=str(held["shorthand"])))
    details = {field: value for field, value in school.items() if field not in _CLUB_OWN_FIELDS}
    # The box is optional, and one left empty says nothing of a site the club already has.
    if details["website_url"] is None:
        del details["website_url"]

    # One write, so the club comes back and takes the school's details under one raise of its version.
    revived = await patch_one_in_db(
        collection=teams_collection,
        db_filter={"_id": held["_id"]},
        update={"$set": {"inactive_since": None, **details}},
        expected_version=None,
        session=session,
        return_document=ReturnDocument.AFTER,
    )
    await record_act(collection=teams_collection, action="team.reactivated", record_id=held["_id"], label=str(revived["name"]), session=session)

    return held["_id"]


async def pull_the_bewerbung_to_accept(
    *,
    bewerbungen_collection: AsyncCollection,
    teams_collection: AsyncCollection,
    db_filter: Mapping[str, Any],
    # The code the administrator set, which only a new school takes.
    shorthand: str | None,
    session: AsyncClientSession,
) -> tuple[Mapping[str, Any], Any, dict[str, Any] | None]:
    """The undecided, complete application an acceptance takes, and its club's id, or `None` and the new school's club to found."""

    bewerbung_raw = await pull_one_from_db(collection=bewerbungen_collection, db_filter=db_filter, session=session)
    refuse(find_triage_refusal(status=str(bewerbung_raw["status"])))
    # In-session, so the block copied into `saison_teams` carries every person's own date and stamp, a confirmation
    # landing mid-request among them.
    refuse(find_unconfirmed_kontakte_refusal(kontakte=bewerbung_raw.get("kontakte")))

    schule = bewerbung_raw.get("schule")
    # A picked club is accepted as picked; a new school's name finds the club bearing it, which keeps its code, whatever
    # `team_id` holds.
    team_id = (
        bewerbung_raw.get("team_id")
        if schule is None
        else await revive_the_club_named(teams_collection=teams_collection, schule=schule, session=session)
    )
    # Ahead of the entry's own faults rather than in their answer: only a drifted client sends the wrong side of it, and a
    # new school's missing code leaves the entry no club to judge.
    refuse_faults(find_acceptance_code_refusal(new_school=schule is not None and team_id is None, shorthand=shorthand))

    # Parsed before the entry judges the season, as a picked club's standing is: a school whose own details make no club
    # is not repaired by picking another group.
    new_team = (
        parse_new_team(composed_team=compose_new_team(schule=schule, shorthand=shorthand)) if schule is not None and team_id is None else None
    )

    return bewerbung_raw, team_id, new_team


async def close_the_accepted_bewerbung(
    *,
    bewerbungen_collection: AsyncCollection,
    outbox_collection: AsyncCollection,
    bewerbung_raw: Mapping[str, Any],
    # The season row the acceptance seated the application's people on.
    row: Mapping[str, Any],
    # The season's stored `start_date`, which the „Zusage“ names.
    saison_starts_on: str,
    version: int,
    note: str | None,
    today: str,
    germany_now: datetime,
    session: AsyncClientSession,
) -> None:
    """Stamp the application accepted into `row`'s club, its people left to the row, and owe each of them the „Zusage“."""

    bewerbung_id, saison_id, team_id, name = bewerbung_raw["_id"], str(row["saison_id"]), row["team_id"], str(row["name"])
    await patch_one_in_db(
        collection=bewerbungen_collection,
        # By `_id` alone: a decision landing after the read conflicts with this write, and the retry's read refuses it, so
        # no status term is reached.
        db_filter={"_id": bewerbung_id},
        # `team_id` too, the one join of a new school's accepted application to the club it produced, and the people leave
        # with the season row's copy, so one copy of each stands.
        update={
            "$set": {
                "status": "accepted",
                "team_id": team_id,
                "decision": {"made_at": today, "reason": None},
                **compose_acceptance_seats(kontakte=bewerbung_raw["kontakte"], confirmations=bewerbung_raw.get("confirmations")),
            }
        },
        session=session,
        expected_version=version,
        return_document=ReturnDocument.BEFORE,
    )
    await record_act(collection=bewerbungen_collection, action="bewerbung.accepted", record_id=bewerbung_id, label=name, session=session)
    await enqueue_mails(
        outbox_collection=outbox_collection,
        session=session,
        mails=[
            OwedMail(
                key=outbox_key(bewerbung_id, "zusage", seats[0]),
                to=email,
                data=FLBewerbungZusageData(
                    kind="bewerbung_zusage",
                    team=name,
                    shorthand=str(row["shorthand"]),
                    saison_id=saison_id,
                    saison_starts_on=saison_starts_on,
                    seats=seats,
                    gruppe=row["gruppe"],
                    trikot_farbe=row["trikot_farbe"],
                    note=note,
                ),
                # To the season row's seats, so the hand-out drops it once its person left the seat.
                team=FLOutboxTeam(saison_id=saison_id, team_id=team_id),
            )
            for email, seats in people_with_address(kontakte=bewerbung_raw.get("kontakte"))
        ],
        now=germany_now,
    )


async def find_open_bewerbung_refusal(
    *, bewerbungen_collection: ReadCollection, saison_id: str, team_id: Any, name: str, path: FieldPath, session: AsyncClientSession
) -> FieldFault | None:
    """`team_entry_bewerbung_open` on `path`, the picked club's: an open application of the season names it, or a new school as it is named."""

    # Through the season's queue index, which carries no collation, so the names are compared on the ids it finds alone.
    open_rows = await pull_whole_from_db(
        collection=bewerbungen_collection, db_filter={"saison_id": saison_id, "status": "submitted"}, projection=["team_id"], session=session
    )
    schools = [row["_id"] for row in open_rows if row.get("team_id") is None]
    named = any(row.get("team_id") == team_id for row in open_rows) or (
        bool(schools)
        and await bewerbungen_collection.find_one(
            {"_id": {"$in": schools}, "schule.team_name": name}, projection={"_id": 1}, collation=GERMAN_CASELESS_COLLATION, session=session
        )
        is not None
    )
    if not named:
        return None

    return FieldFault(path=path, code=Code.TEAM_ENTRY_BEWERBUNG_OPEN, status=HTTPStatus.CONFLICT)


async def find_taken_name_refusal(
    *,
    saison_teams_collection: AsyncCollection,
    saison_id: str,
    name: str,
    session: AsyncClientSession,
) -> FieldFault | None:
    """`team_name_taken` on the box naming the club: a club of the season plays under the name, one that left included."""

    held = await saison_teams_collection.find_one(
        {"saison_id": saison_id, "name": name}, projection={"_id": 1}, collation=GERMAN_CASELESS_COLLATION, session=session
    )
    if held is None:
        return None

    return FieldFault(path=("schule", "team_name"), code=Code.TEAM_NAME_TAKEN, status=HTTPStatus.CONFLICT)


async def refuse_a_full_gruppe(
    *,
    saison_teams_collection: AsyncCollection,
    saisons_collection: AsyncCollection,
    saison_id: str,
    gruppe: FLGruppenNames,
    rules: FLSaisonRules,
    # Required: the anchor below is what closes the race, so forgetting the session has to be a
    # TypeError at the call rather than a silent reopening of it.
    session: AsyncClientSession,
) -> None:
    """Refuse `entry_gruppe_not_offered` and `entry_gruppe_full` for one club placed into one group, by an entry or a move."""

    # A count is a read, which a snapshot re-validates nowhere, so two entrants pass one figure
    # unless something puts them in one write set.
    await anchor_in_db(
        collection=saisons_collection,
        db_filter={"_id": saison_id},
        session=session,
    )

    occupied = await saison_teams_collection.count_documents({"saison_id": saison_id, "gruppe": gruppe}, session=session)

    refuse(find_entry_refusal(gruppe=gruppe, rules=rules, occupied=occupied))


async def pull_a_team_to_enter(
    *,
    teams_collection: AsyncCollection,
    team_id: Any,
    # Required: the anchor below closes the race, so forgetting the session has to be a TypeError at the call.
    session: AsyncClientSession,
) -> Mapping[str, Any]:
    """The club a junction row is about to name, read for `team_retired` and for the identity the row copies."""

    # Anchored: a retirement judges junction rows and writes only the club, so only a write to the club puts an entry in
    # its write set.
    return await pull_and_anchor_one_in_db(
        collection=teams_collection, db_filter={"_id": team_id}, projection=["name", "shorthand", "inactive_since"], session=session
    )


async def found_a_team(*, teams_collection: AsyncCollection, team: Mapping[str, Any], session: AsyncClientSession) -> Any:
    """Write a new club, its `shorthand` judged by the caller; its id."""

    return (await insert_live(collection=teams_collection, document=dict(team), session=session)).inserted_id


async def enter_a_team(
    *,
    teams_collection: AsyncCollection,
    saison_teams_collection: AsyncCollection,
    saisons_collection: AsyncCollection,
    # The club the league holds, or `None` where `new_team` is the club to found.
    team_id: Any,
    new_team: Mapping[str, Any] | None,
    saison_id: str,
    gruppe: FLGruppenNames,
    trikot_farbe: FLTrikotFarbe | None,
    # The people an acceptance brings, each seat confirmed by its own person; `None` for an entry, which seats nobody.
    kontakte: Mapping[str, Any] | None,
    session: AsyncClientSession,
) -> Mapping[str, Any]:
    """Judge this club's entry and write its row, founding a new club first in the caller's transaction; the row written."""

    saison_raw = await pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}, session=session)

    if new_team is None:
        # An id naming nothing 404s here rather than inserting a row pointing at no club.
        team_raw = await pull_a_team_to_enter(teams_collection=teams_collection, team_id=team_id, session=session)

        # Before the count: the club's standing in the league cannot be repaired by picking another group, so nobody
        # should be handed a capacity figure to act on first.
        refuse(find_team_entry_refusal(inactive_since=team_raw.get("inactive_since")))

        # A club entered since the page offered it, by an entry or by another application naming it: by this code, ahead
        # of the junction's unique index, which answers only a race.
        entered = await saison_teams_collection.find_one({"saison_id": saison_id, "team_id": team_id}, projection={"_id": 1}, session=session)
        refuse(find_already_entered_refusal(entered=entered is not None))
        name, shorthand = str(team_raw["name"]), str(team_raw["shorthand"])
    else:
        # A club being founded has neither left the league nor been entered.
        name, shorthand = str(new_team["name"]), str(new_team["shorthand"])

    refuse(find_entry_saison_refusal(saison_status=str(saison_raw["status"])))
    await refuse_a_full_gruppe(
        saison_teams_collection=saison_teams_collection,
        saisons_collection=saisons_collection,
        saison_id=saison_id,
        gruppe=gruppe,
        # Validated, not read raw: a season missing the capacity keys fails here rather than admitting a team against a
        # bound nobody chose.
        rules=FLSaisonRules.model_validate(saison_raw["rules"]),
        session=session,
    )
    refuse_faults(
        await find_taken_trikot_farbe_refusal(
            saison_teams_collection=saison_teams_collection, saison_id=saison_id, trikot_farbe=trikot_farbe, own_id=None, session=session
        ),
        None
        if new_team is None
        else await find_taken_shorthand_refusal(teams_collection=teams_collection, shorthand=shorthand, own_id=None, session=session),
    )

    if new_team is not None:
        team_id = await found_a_team(teams_collection=teams_collection, team=new_team, session=session)
    document = compose_saison_team(
        saison_id=saison_id, team_id=team_id, gruppe=gruppe, trikot_farbe=trikot_farbe, name=name, shorthand=shorthand, kontakte=kontakte
    )
    await post_one_to_db(collection=saison_teams_collection, document=document, session=session)

    return document


async def fields_the_team(*, spiele_collection: ReadCollection, saison_id: str, team_id: Any, session: AsyncClientSession) -> bool:
    """Whether a match of the season fields this club, as each one does from the draw on."""

    spiel = await spiele_collection.find_one(build_team_spiele_filter(saison_id=saison_id, team_id=team_id), {"_id": 1}, session=session)
    return spiel is not None


async def refuse_a_gruppe_move(
    *,
    spiele_collection: AsyncCollection,
    saison_teams_collection: AsyncCollection,
    saisons_collection: AsyncCollection,
    team_id: Any,
    saison_id: str,
    gruppe: FLGruppenNames,
    rules: FLSaisonRules,
    session: AsyncClientSession,
) -> None:
    """Refuse moving this club into `gruppe` while its fixtures are drawn or the group is full, the entry's status gate aside."""

    drawn = await fields_the_team(spiele_collection=spiele_collection, saison_id=saison_id, team_id=team_id, session=session)
    refuse(find_gruppe_move_refusal(drawn=drawn))

    await refuse_a_full_gruppe(
        saison_teams_collection=saison_teams_collection,
        saisons_collection=saisons_collection,
        saison_id=saison_id,
        gruppe=gruppe,
        rules=rules,
        session=session,
    )


async def write_the_team(
    *,
    teams_collection: AsyncCollection,
    saison_teams_collection: AsyncCollection,
    saisons_collection: AsyncCollection,
    team_id: Any,
    team: Mapping[str, Any],
    session: AsyncClientSession,
) -> Mapping[str, Any]:
    """Write a club and rename its unfinished seasons' rows, the caller judging version, shorthand and name."""

    stored = await patch_one_in_db(
        collection=teams_collection,
        db_filter={"_id": team_id},
        update={"$set": dict(team)},
        expected_version=None,
        session=session,
        return_document=ReturnDocument.AFTER,
    )

    # Read through the session, so a season closed by a concurrent write cannot leave the junction rewritten and its
    # fixtures not, or the reverse.
    open_saisons = await pull_whole_from_db(
        collection=saisons_collection, db_filter={"status": {"$ne": "past"}}, projection=["_id"], session=session
    )
    open_saison_ids = [row["_id"] for row in open_saisons]
    # A read alone joins no write set, and the rollover writes no club row, so without this a season closed under the
    # rename would have its rows renamed after it closed; anchored, the rollover's demotion conflicts with the rename and
    # the retry reads the season `past`.
    await anchor_in_db(collection=saisons_collection, db_filter={"_id": {"$in": open_saison_ids}}, session=session)

    await patch_many_in_db(
        collection=saison_teams_collection,
        db_filter={"team_id": team_id, "saison_id": {"$in": open_saison_ids}},
        update={"$set": {"name": team["name"], "shorthand": team["shorthand"]}},
        session=session,
    )

    return stored


async def pull_tabelle(
    *, teams_collection: ReadCollection, spiele_collection: ReadCollection, saison_id: str, rules: FLSaisonRules
) -> FLTabelle:
    """One season's standing over the group phase, its figures counted off the group fixtures read here, as the bracket counts them."""

    teams_raw, spiele_raw = await concurrently(
        aggregate_many_from_db(collection=teams_collection, pipeline=build_team_pipeline(saison_id=saison_id), collation=GERMAN_COLLATION),
        pull_whole_from_db(
            collection=spiele_collection,
            db_filter={"saison_id": saison_id, "saison_phase": "gruppenphase"},
        ),
    )
    spiele = FLSpielListAdapter.validate_python(spiele_raw)
    by_team = build_statistik_by_team(spiele, rules)
    teams = FLTeamListAdapter.validate_python([{**team, "statistik": by_team.get(team["_id"], ZERO_STATISTIK)} for team in teams_raw])

    return build_tabelle(teams=teams, spiele=spiele, rules=rules)


async def pull_the_logo_id(
    *, pictures_collection: ReadCollection, team_id: Any, session: AsyncClientSession | None = None
) -> CustomObjectId | None:
    """The club's logo by its id, `None` where it has none."""

    logo = await pictures_collection.find_one({"owner_id": team_id}, {"_id": 1}, session=session)

    return None if logo is None else logo["_id"]


async def pull_team_names_and_codes(*, teams_collection: ReadCollection, team_ids: Iterable[Any]) -> tuple[dict[Any, str], dict[Any, str]]:
    """These clubs' names and codes off their `teams` documents, in one read and no command for none; a club no document holds is absent."""

    wanted = list({team_id for team_id in team_ids if team_id is not None})
    teams = (
        []
        if not wanted
        else await pull_many_from_db(
            collection=teams_collection, db_filter={"_id": {"$in": wanted}}, projection=["name", "shorthand"], limit=LIST_LIMIT_DEFAULT
        )
    )

    return {team["_id"]: str(team.get("name") or "") for team in teams}, {team["_id"]: str(team.get("shorthand") or "") for team in teams}


async def pull_saison_team_names(*, saison_teams_collection: ReadCollection, saison_id: str) -> Mapping[CustomObjectId, str]:
    """Each club of the season by the name it plays that season under, never today's: a list of the season shows that name."""

    rows = await pull_whole_from_db(
        collection=saison_teams_collection,
        db_filter={"saison_id": saison_id},
        projection=["team_id", "name"],
    )

    return {row["team_id"]: str(row["name"]) for row in rows}
