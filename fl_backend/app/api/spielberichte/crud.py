from collections.abc import Iterable, Mapping
from datetime import datetime
from typing import Any

from bson import ObjectId
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.spielberichte.schemas import (
    FLSpielberichtBericht,
    FLSpielberichtBerichtPayload,
    FLSpielberichtSpieler,
)
from app.api.spielberichte.services import (
    SPIEL_FIELDS,
    STATE_SPIEL_FIELDS,
    BerichtContext,
    bericht_state_of,
    bericht_unchanged,
    build_bericht_kader_pipeline,
    build_saison_spielbericht_texts_filter,
    build_submitted_pipeline,
    compose_bericht_update,
    compose_new_bericht,
    live_kader,
    named_ids_of,
    sides_of,
)
from app.api.spiele.schemas import team_id_of
from app.api.spiele.services import build_named_spiele_pipeline
from app.core.crud import (
    GERMAN_COLLATION,
    VERSION_FIELD,
    aggregate_many_from_db,
    anchor_in_db,
    patch_many_in_db,
    patch_one_in_db,
    post_one_to_db,
    pull_one_from_db,
    pull_whole_from_db,
)
from app.core.exceptions import DocumentNotFoundError
from app.core.readonly import ReadCollection
from app.core.recording import ACT_BY_SYSTEM, record_act
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.literals import SIDES, FLSpielSide


async def pull_bericht_context(
    *,
    spiele_collection: ReadCollection,
    saisons_collection: ReadCollection,
    saison_spieler_collection: ReadCollection,
    spiel_id: ObjectId,
    session: AsyncClientSession | None,
) -> BerichtContext:
    """The fixture, what its report reads of its season and both clubs' squads, under `session`, or `document_not_found` for no fixture."""

    # Through the name join, which the form's heading reads.
    found = await aggregate_many_from_db(
        collection=spiele_collection, pipeline=build_named_spiele_pipeline({"_id": spiel_id}, projection=SPIEL_FIELDS), session=session
    )
    if not found:
        raise DocumentNotFoundError()
    spiel = found[0]
    team_ids = [team_id for side in SIDES if (team_id := team_id_of(spiel, side)) is not None]
    saison_id = str(spiel["saison_id"])

    kader = await aggregate_many_from_db(
        collection=saison_spieler_collection,
        pipeline=build_bericht_kader_pipeline(saison_id=saison_id, team_ids=team_ids),
        collation=GERMAN_COLLATION,
        session=session,
    )

    saison = await saisons_collection.find_one(
        {"_id": saison_id}, projection={"_id": 0, "status": 1, "rules.elfmeterschiessen_win_points": 1}, session=session
    )
    # A fixture's season row stands for as long as the fixture does.
    assert saison is not None

    return BerichtContext(
        spiel=spiel,
        kader=kader,
        saison_status=saison["status"],
        elfmeterschiessen_in_gruppenphase=saison["rules"]["elfmeterschiessen_win_points"] is not None,
    )


async def pull_named(
    *,
    spieler_collection: ReadCollection,
    context: BerichtContext,
    kader_open: bool,
    bericht: Mapping[str, Any] | None,
    session: AsyncClientSession | None,
) -> list[FLSpielberichtSpieler]:
    """Every pupil the block names outside the squads served, so a stored entry keeps its name; every one where none is served."""

    live = {row["spieler_id"] for side in SIDES for row in live_kader(context, side)} if kader_open else set()
    outside = set().union(*named_ids_of(bericht).values()) - live
    rows = {row["spieler_id"]: row for row in context.kader if row["spieler_id"] in outside}
    # A pupil of neither side's club, such as one of a club a knockout slot has since replaced: read off their record.
    rest = outside - rows.keys()
    people = (
        []
        if not rest
        else await pull_whole_from_db(
            collection=spieler_collection,
            db_filter={"_id": {"$in": sorted(rest)}},
            projection=["first_name", "last_name"],
            session=session,
        )
    )

    named = {person["_id"]: person for person in people}

    return [
        *(FLSpielberichtSpieler.model_validate(row) for row in rows.values()),
        *(
            FLSpielberichtSpieler(
                spieler_id=spieler_id,
                first_name=named.get(spieler_id, {}).get("first_name"),
                last_name=named.get(spieler_id, {}).get("last_name"),
                nummer=None,
            )
            for spieler_id in sorted(rest)
        ),
    ]


async def anchor_the_pupils_named(*, spieler_collection: AsyncCollection, spieler_ids: Iterable[ObjectId], session: AsyncClientSession) -> None:
    """One anchor over every pupil a write newly names, so an erasure of one of them conflicts with it."""

    ids = sorted(set(spieler_ids))
    if not ids:
        return

    await anchor_in_db(collection=spieler_collection, db_filter={"_id": {"$in": ids}}, session=session)


async def write_bericht(
    *,
    spielberichte_collection: AsyncCollection,
    spiel_raw: Mapping[str, Any],
    saved: Mapping[str, Any] | None,
    payload: FLSpielberichtBerichtPayload,
    now: datetime,
    # Required with no default: the `version` the form was served, null where it showed no report, which the caller
    # has judged against `saved`.
    version: int | None,
    session: AsyncClientSession,
) -> Mapping[str, Any]:
    """The block written whole, created by its first save or replaced, answering the document as it then stands."""

    # Off the fixture this write judged: a correction landing mid-write leaves the clubs before it stamped, and the
    # report reads `sides_changed`, never adoptable.
    sides = sides_of(spiel_raw)

    if saved is None:
        # A first save committing while this one runs conflicts with it on `uniq_spielbericht_spiel_id`, and the
        # retry reads that save's document, which a null `version` no longer matches.
        await post_one_to_db(
            collection=spielberichte_collection,
            document={
                "saison_id": spiel_raw["saison_id"],
                "spiel_id": spiel_raw["_id"],
                "bericht": compose_new_bericht(payload, sides=sides, now=now),
            },
            session=session,
        )
        return await pull_one_from_db(collection=spielberichte_collection, db_filter={"spiel_id": spiel_raw["_id"]}, session=session)

    if bericht_unchanged(payload, saved["bericht"], sides):
        return saved

    # `AFTER`: the view answers the document as written.
    return await patch_one_in_db(
        collection=spielberichte_collection,
        db_filter={"_id": saved["_id"]},
        update=compose_bericht_update(payload, sides=sides),
        expected_version=version,
        session=session,
        return_document=ReturnDocument.AFTER,
    )


async def count_submitted_berichte(*, spielberichte_collection: ReadCollection, saison_id: str, session: AsyncClientSession | None) -> int:
    """How many of the season's fixtures hold a submitted report, under `session`, joined as the reads join so the two agree."""

    counted = await aggregate_many_from_db(
        collection=spielberichte_collection,
        pipeline=[*build_submitted_pipeline(saison_id=saison_id, spiel_fields={"_id": 1}), {"$count": "berichte"}],
        session=session,
    )

    return counted[0]["berichte"] if counted else 0


async def strip_the_saisons_spielberichte(
    *,
    spielberichte_collection: AsyncCollection,
    saison_id: str,
    # The caller has judged the season after ended, outside this session: a past season never reopens, so that still holds.
    session: AsyncClientSession,
) -> int:
    """Once the season after `saison_id` has ended, every report's remarks, answering how many reports it stripped."""

    stripped = await patch_many_in_db(
        collection=spielberichte_collection,
        db_filter=build_saison_spielbericht_texts_filter(saison_id),
        update={"$set": {"bericht.remarks": None}},
        session=session,
    )
    if stripped.modified_count:
        await record_act(
            collection=spielberichte_collection,
            action="retention.spielberichte",
            by=ACT_BY_SYSTEM,
            saison_id=saison_id,
            count=stripped.modified_count,
            session=session,
        )

    return stripped.modified_count


async def stamp_the_decision(
    *,
    spielberichte_collection: AsyncCollection,
    spiel_id: CustomObjectId,
    # The report document's `version` the editor read, which names the content its administrator saw.
    version: int,
    # The clubs the save leaves on the fixture: a report written about others credits neither.
    sides: Mapping[FLSpielSide, ObjectId | None],
    # The fixture save's own, so a save that does not commit takes its stamp back with it.
    session: AsyncClientSession,
) -> bool:
    """Stamp the administrator's decision on the report while its document still stands at `version`, answering whether it did."""

    # A fan-out, since `patch_one_in_db`'s miss would raise and whether a miss refuses is the save's to decide; the stamp
    # raises `version`, so the referee's form read before it saves stale once.
    stamped = await patch_many_in_db(
        collection=spielberichte_collection,
        db_filter={"spiel_id": spiel_id, VERSION_FIELD: version, **{f"bericht.sides.{side}": sides[side] for side in SIDES}},
        update={"$set": {"bericht.adopted": True}},
        session=session,
    )

    return stamped.modified_count > 0


async def set_aside_a_differing_bericht(
    *,
    spiele_collection: AsyncCollection,
    spielberichte_collection: AsyncCollection,
    spiel_id: CustomObjectId,
    # The report document's `version` the editor showed: a correction sent since stays open, since nobody decided on it.
    version: int,
    # The fixture save's own, after its write: the stamp and the result commit together or not at all.
    session: AsyncClientSession,
) -> None:
    """Set the fixture's report aside where the result the save leaves differs from its proposal, while it stands at `version`."""

    document = await spielberichte_collection.find_one({"spiel_id": spiel_id}, {"bericht": 1}, session=session)
    if document is None:
        return

    spiel_raw = await pull_one_from_db(
        collection=spiele_collection, db_filter={"_id": spiel_id}, projection=STATE_SPIEL_FIELDS, session=session
    )
    if bericht_state_of(FLSpielberichtBericht.model_validate(document["bericht"]), spiel_raw) != "differing":
        return

    await stamp_the_decision(
        spielberichte_collection=spielberichte_collection,
        spiel_id=spiel_id,
        version=version,
        sides=sides_of(spiel_raw),
        session=session,
    )


async def empty_pupil_entries_in_session(
    *,
    spielberichte_collection: AsyncCollection,
    spieler_id: CustomObjectId,
    # The erasure's own, so no report loses a name to an erasure that rolled back.
    session: AsyncClientSession,
) -> None:
    """Make every scorer and card entry naming this pupil name nobody.

    The report stands as the league's record of the match, its adoption with it: this write raises the document's
    `version` and leaves `bericht.adopted` as it stands.
    """

    # One update over both arrays, each through its own `$[<identifier>]`, narrowed to the reports holding an entry to
    # change, since an array-filtered update reaches `patch_many_in_db` unnarrowed.
    await patch_many_in_db(
        collection=spielberichte_collection,
        db_filter={"$or": [{"bericht.scorers.spieler_id": spieler_id}, {"bericht.cards.spieler_id": spieler_id}]},
        update={"$set": {"bericht.scorers.$[goal].spieler_id": None, "bericht.cards.$[card].spieler_id": None}},
        array_filters=[{"goal.spieler_id": spieler_id}, {"card.spieler_id": spieler_id}],
        session=session,
    )
