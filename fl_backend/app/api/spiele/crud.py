from collections.abc import Mapping, Sequence, Set
from dataclasses import dataclass
from datetime import datetime
from http import HTTPStatus
from typing import Annotated, Any, Final, NamedTuple

from fastapi import Depends
from pymongo import ReturnDocument
from pymongo.asynchronous.client_session import AsyncClientSession
from pymongo.asynchronous.collection import AsyncCollection

from app.api.aufstellungen.crud import drop_nameless_entries
from app.api.outbox.services import enqueue_mails
from app.api.saisons.schemas import FLSaisonRules
from app.api.saisons.services import find_saison_past_refusal, has_started
from app.api.spielberichte.crud import stamp_the_adoption
from app.api.spielberichte.services import sides_of
from app.api.spielbestaetigungen.crud import JUDGED_SPIEL_FIELDS, anchor_the_referees_told, pull_named_spiele, pull_party_names
from app.api.spielbestaetigungen.services import (
    CLOSE_FIELDS,
    LiftNotice,
    build_call_off_told_filter,
    build_holding_filter,
    lift_notices_of,
    lifts_a_call_off,
    parties_mailed,
    parties_told_of_the_change,
    party_key,
    reinstated_notice_of,
)
from app.api.spiele.schemas import (
    SPIEL_PATCH_WRITTEN_FIELDS,
    FLBracketFault,
    FLPatchSpielDataPayload,
    FLPatchSpielDataResponse,
    FLSpiel,
    FLSpielCommon,
    FLSpielJoinedInternal,
    FLSpielListAdapter,
    FLSpielQuelleGruppe,
    FLSpielSlotHolder,
    FLSpielSlotHolderListAdapter,
    FLSpielTeamField,
    FLSpielVoidedErgebnis,
    is_played,
)
from app.api.spiele.services import (
    BookedReferee,
    BookedSlot,
    BookedVenue,
    BracketResolution,
    ResolvedReferences,
    SaisonMembership,
    SlotAdvancement,
    SlotClaim,
    SpieltagRelease,
    apply_payload_to_spiel,
    build_slot_holder_filter,
    find_advancement_occupancy_refusal,
    find_booking_refusal,
    find_claims_made,
    find_clash_refusal,
    find_departed_occupants,
    find_double_bookings,
    find_double_entries,
    find_eligibility_refusal,
    find_ergebnis_before_start_refusal,
    find_referee_to_anchor,
    find_result_removal_refusal,
    find_retired_bookings,
    find_slot_claims,
    find_spiel_date_refusal,
    find_state_refusal,
    find_team_not_in_saison_refusal,
    find_voided_ergebnisse_refusal,
    find_wiring_refusal,
    judge_spieltag_occupancy,
    recipients_named,
    reopens,
    resolve_bracket,
    slots_booked_against,
    stored_in_slice,
    voided_ergebnisse_of,
)
from app.api.teams.schemas import FLTeamListAdapter
from app.api.teams.services import ZERO_STATISTIK, build_statistik_by_team, build_team_pipeline, offered_gruppen
from app.api.teams.standings import DecidedStanding, build_decided_standings
from app.core import clock
from app.core.codes import Code
from app.core.collections import Collection
from app.core.crud import (
    VERSION_FIELD,
    aggregate_many_from_db,
    anchor_in_db,
    find_stale_save_refusal,
    patch_one_in_db,
    pull_many_from_db,
    pull_one_from_db,
    pull_whole_from_db,
    refuse,
    refuse_faults,
)
from app.core.dependencies import (
    AufstellungenCollection,
    SaisonsCollection,
    SaisonTeamsCollection,
    SchiedsrichterCollection,
    SpielberichteCollection,
    SpieleCollection,
    SpielorteCollection,
    SpieltageCollection,
    TeamsCollection,
)
from app.core.exceptions import APIError
from app.core.readonly import ReadCollection
from app.core.recording import FLAction, record_act
from app.shared.einwilligung import is_confirmed
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.literals import FLGruppenNames, FLSpielSide


async def _resolve_one_saison(
    teams_collection: ReadCollection,
    saison_id: str,
    rules: FLSaisonRules,
    spiele: Sequence[FLSpielCommon],
    session: AsyncClientSession | None = None,
) -> BracketResolution:
    """One season's bracket resolved against its own standings.

    Shared by the write path and the fault derivation, so no second implementation can answer
    differently about who finished second.
    """

    referenced_gruppen: set[FLGruppenNames] = {
        quelle.gruppe for spiel in spiele for quelle in (spiel.team1_quelle, spiel.team2_quelle) if isinstance(quelle, FLSpielQuelleGruppe)
    }

    # The groups the season runs alone: the walk reads a reference to a group handed no standing as
    # wiring the save refuses, where a standing built for one would have it report a table too short.
    gruppen_to_decide = referenced_gruppen & set(offered_gruppen(rules.number_of_gruppen))

    standings: Mapping[FLGruppenNames, DecidedStanding] = {}
    if gruppen_to_decide:
        # The Tabelle's own pipeline, so the bracket ranks the clubs the site's table ranks, and
        # `include_inactive` stays default: a club that table withholds must hold no placing the bracket
        # honours.

        # No `GERMAN_COLLATION`, unlike the reads that serve that pipeline to a page: what comes back
        # here is grouped and ranked by points, so its order reaches nobody and would only cost the
        # junction join its index.
        teams_raw = await aggregate_many_from_db(
            collection=teams_collection, pipeline=build_team_pipeline(saison_id=saison_id), session=session
        )

        # The group phase alone: a head-to-head drawn from playoff matches would break a tie on
        # results those points never saw. It is also the scope the figures below are derived at.
        gruppenphase = [spiel for spiel in spiele if spiel.saison_phase == "gruppenphase"]

        # From the fixtures argued, never re-read: the preview hands in a season this collection
        # does not hold yet, so a table read back from it would rank the save's fixtures while the
        # walk ranks the preview's.
        by_team = build_statistik_by_team(gruppenphase, rules)

        standings = build_decided_standings(
            teams=FLTeamListAdapter.validate_python([{**team, "statistik": by_team.get(team["_id"], ZERO_STATISTIK)} for team in teams_raw]),
            spiele=gruppenphase,
            rules=rules,
            gruppen=gruppen_to_decide,
        )

    return resolve_bracket(spiele, standings)


async def bracket_faults_of(
    *,
    spiele: Sequence[FLSpielJoinedInternal],
    rules: FLSaisonRules,
    saison_id: str,
    spiele_collection: ReadCollection,
    teams_collection: ReadCollection,
    spielorte_collection: ReadCollection,
    schiedsrichter_collection: ReadCollection,
) -> list[FLBracketFault]:
    """Every derived fault in one season, judged over its fixtures as the caller read them through `build_spiele_pipeline`.

    The fixtures are handed in rather than read here, so a read showing them beside their faults judges both on its one
    read of them. The internal fixture: `find_departed_occupants` orders a fault on the day a club left, which no served
    side carries.
    """

    resolution = await _resolve_one_saison(teams_collection=teams_collection, saison_id=saison_id, rules=rules, spiele=spiele)
    faults: list[FLBracketFault] = [*resolution.bracket_faults]

    # From the joined fixtures, not the resolution: this compares a fixture's date against a junction
    # record, so it sits beside the walk and covers group fixtures too.
    faults.extend(find_departed_occupants(spiele))

    # Beside the walk too, so it covers group fixtures, and over whatever the read returned. Nothing ties a
    # fixture's `saison_id` to its matchday's, so a scoped read cannot report a clash spanning two.
    faults.extend(find_double_entries(spiele))

    # Beside it too, each a booking rule's state: a bracket resolution, or a side emptied for a Spieltag
    # clash, reopening a fixture stores one without judging it.
    faults.extend(
        find_retired_bookings(
            spiele,
            retired_venues=await _retirement_days(
                spielorte_collection, {spiel.spielort.spielort_id for spiel in spiele if spiel.spielort is not None}
            ),
            retired_referees=await _retirement_days(
                schiedsrichter_collection, {spiel.schiedsrichter.schiedsrichter_id for spiel in spiele if spiel.schiedsrichter is not None}
            ),
        )
    )
    claims = [claim for spiel in spiele for claim in find_slot_claims(spiel)]
    faults.extend(find_double_bookings(spiele, await pull_slot_holders(spiele_collection=spiele_collection, claims=claims)))

    return faults


async def _retirement_days(collection: ReadCollection, ids: Set[Any]) -> dict[Any, str]:
    """The day each retired row among `ids` retired; a current row is absent, so the report reads a key missing as current."""

    if not ids:
        return {}

    rows = await pull_many_from_db(
        collection=collection,
        db_filter={"_id": {"$in": list(ids)}, "inactive_since": {"$ne": None}},
        projection={"inactive_since": 1},
        # `_id` is unique, so `len(ids)` rows is the whole answer and the cap can never cut it short.
        limit=len(ids),
    )

    return {row["_id"]: row["inactive_since"] for row in rows}


async def pull_slot_holders(
    *,
    spiele_collection: ReadCollection,
    claims: Sequence[SlotClaim],
    session: AsyncClientSession | None = None,
) -> list[FLSpielSlotHolder]:
    """Every fixture of any season that may hold one of `claims`' rows within the buffer.

    One read for a save's refusal and for its report, so neither can name a clash the other misses.
    """

    if not claims:
        return []

    holders = await pull_whole_from_db(
        collection=spiele_collection,
        db_filter=build_slot_holder_filter(claims),
        projection={"saison_id": 1, "spiel_nr": 1, "date": 1, "time": 1, "spielort": 1, "schiedsrichter": 1},
        session=session,
    )

    # Validated, not read as raw dicts: the clash rule splits each holder's `time`.
    return FLSpielSlotHolderListAdapter.validate_python(holders)


async def pull_booked_slots(
    *,
    spiele_collection: ReadCollection,
    spiel_id: CustomObjectId,
    claims: Sequence[SlotClaim],
    session: AsyncClientSession | None = None,
) -> list[BookedSlot]:
    """Every other fixture's booking one of `claims` meets, as `spiel_double_booked` compares them.

    `claims` is the caller's choice, and a save judges `find_claims_made`'s rather than every claim
    its fixture makes.
    """

    holders = await pull_slot_holders(spiele_collection=spiele_collection, claims=claims, session=session)

    return [slot for claim in claims for slot in slots_booked_against(claim, holders, spiel_id=spiel_id)]


# What `membership_of` reads off a `saison_teams` row.
MEMBERSHIP_FIELDS: Final = ["team_id", "austritt", "name"]


def membership_of(row: Mapping[str, Any]) -> SaisonMembership:
    """One `saison_teams` row as the eligibility rule judges its club, by the name it plays this season under."""

    # The `.get` is for the null record: a present `austritt` always carries a `date`.
    return SaisonMembership(name=row["name"], departed_from=(row["austritt"] or {}).get("date"))


async def pull_saison_membership(
    saison_teams_collection: ReadCollection,
    saison_id: str,
    session: AsyncClientSession | None = None,
) -> dict[CustomObjectId, SaisonMembership]:
    """Which teams hold a row for this season, under which name, and from which day each is out.

    Not `build_team_pipeline`, which withholds a retired club outside `past` seasons: a refusal about
    this season must see its row.
    """

    rows = await pull_whole_from_db(
        collection=saison_teams_collection,
        db_filter={"saison_id": saison_id},
        projection=MEMBERSHIP_FIELDS,
        session=session,
    )

    return {row["team_id"]: membership_of(row) for row in rows}


class SpieltagSpan(NamedTuple):
    start: str | None
    end: str | None


async def pull_spieltag_span(
    *,
    spieltage_collection: ReadCollection,
    spieltag_id: CustomObjectId,
    session: AsyncClientSession | None = None,
) -> SpieltagSpan | None:
    """The dates a fixture on this matchday must fall between, or `None` where the id names no matchday.

    `find_one` rather than `pull_one_from_db`'s 404: the date rule leaves a missing matchday alone.
    """

    row = await spieltage_collection.find_one({"_id": spieltag_id}, {"start": 1, "end": 1}, session=session)
    if row is None:
        return None

    # Raw, never through `str()`: a drawn matchday stores a null span, and "None" sorts above every
    # date, so a stringified one would refuse every fixture the season drew.
    return SpieltagSpan(start=row["start"], end=row["end"])


async def pull_booked_venue(
    spielorte_collection: ReadCollection,
    spielort_id: CustomObjectId | None,
    session: AsyncClientSession | None = None,
) -> BookedVenue | None:
    """The venue this payload's reference names, or `None` for no reference and for one naming no row.

    `find_one` rather than `pull_one_from_db`'s 404: an id the admin picked wrongly is a refusal
    about the payload, not a missing fixture.
    """

    if spielort_id is None:
        return None

    row = await spielorte_collection.find_one({"_id": spielort_id}, {"inactive_since": 1}, session=session)
    if row is None:
        return None

    return BookedVenue(inactive_since=row["inactive_since"])


async def pull_booked_referee(
    schiedsrichter_collection: ReadCollection,
    schiedsrichter_id: CustomObjectId | None,
    session: AsyncClientSession | None = None,
) -> BookedReferee | None:
    """The referee this payload's reference names, or `None` for no reference and for one naming no row."""

    if schiedsrichter_id is None:
        return None

    row = await schiedsrichter_collection.find_one(
        {"_id": schiedsrichter_id}, {"inactive_since": 1, "einwilligung.confirmed_at": 1}, session=session
    )
    if row is None:
        return None

    return BookedReferee(inactive_since=row["inactive_since"], confirmed=is_confirmed(row.get("einwilligung")))


async def anchor_a_booked_referee(
    *,
    schiedsrichter_collection: AsyncCollection,
    schiedsrichter_id: CustomObjectId,
    # Required: the anchor below is what closes the race.
    session: AsyncClientSession,
) -> None:
    """Put a write booking this referee in the write set of `schiedsrichter_still_assigned` and of the erasure.

    Both judge fixtures and write this row.
    """

    await anchor_in_db(
        collection=schiedsrichter_collection,
        db_filter={"_id": schiedsrichter_id},
        session=session,
    )


def referees_booked_again[Rewrite: (SlotAdvancement, SpieltagRelease)](
    *,
    season: Sequence[FLSpiel],
    rewrites: Sequence[Rewrite],
) -> list[CustomObjectId]:
    """Every referee a rewrite books afresh by reopening their fixture.

    Called by the release and the resolution alike, so neither anchors what the other leaves alone. A rewrite keeps the
    booking it finds.
    """

    by_id = {spiel.id: spiel for spiel in season}
    booked_again: list[CustomObjectId] = []

    for rewrite in rewrites:
        stored = by_id[rewrite.spiel_id]
        # The result goes and only a no-show goes with it: a cancellation names no side and survives, so a
        # called-off fixture stays out of those still to be played.
        reopened = reopens(stored, ergebnis=None, sonderereignis=None if rewrite.voided_sonderereignis is not None else stored.sonderereignis)

        # A lifted no-show claims its slot again even on a fixture that stays unplayed, which `spiel_double_booked` judges.
        if not reopened and rewrite.voided_sonderereignis is None:
            continue

        if stored.schiedsrichter is not None and stored.schiedsrichter.schiedsrichter_id is not None:
            booked_again.append(stored.schiedsrichter.schiedsrichter_id)

    return booked_again


async def preview_bracket_after_patch(
    teams_collection: ReadCollection,
    saison_id: str,
    rules: FLSaisonRules,
    season: Sequence[FLSpiel],
    patched: FLSpiel,
    releases: Sequence[SpieltagRelease],
) -> tuple[list[FLSpielVoidedErgebnis], list[FLSpielVoidedErgebnis]]:
    """What saving this payload would move and destroy, writing nothing.

    The same `_resolve_one_saison` the save uses, over a season rebuilt in memory with the releases
    substituted first: a released slot can be refilled by the resolution.
    """

    substituted = {patched.id: patched}
    for release in releases:
        current = substituted.get(release.spiel_id) or next(spiel for spiel in season if spiel.id == release.spiel_id)
        substituted[release.spiel_id] = apply_release_to_spiel(current, release)

    would_hold = [substituted.get(spiel.id, spiel) for spiel in season]
    resolution = await _resolve_one_saison(
        teams_collection=teams_collection,
        saison_id=saison_id,
        rules=rules,
        spiele=would_hold,
    )

    # Raised here as well as at the save, so the preview cannot report a resolution the save refuses:
    # the rail would then invite an edit that 409s on the button beside it.
    refuse(find_advancement_occupancy_refusal(would_hold, resolution.advancements))

    return (
        [report_rewrite(advancement) for advancement in resolution.advancements],
        [report_rewrite(release) for release in releases],
    )


def _stored_side(side: FLSpielTeamField | None) -> Mapping[str, Any] | None:
    """One resolved side as the document stores it; `include` is `FLSpielTeamField`'s field set, so no join can denormalise into it."""

    if side is None:
        return None

    # `keep_oid` keeps `team_id` an ObjectId: stored as a string, it would match no lookup by id.
    return side.model_dump(context={"keep_oid": True}, include=set(FLSpielTeamField.model_fields))


async def advance_bracket_winners(
    spiele_collection: AsyncCollection,
    teams_collection: AsyncCollection,
    saison_id: str,
    rules: FLSaisonRules,
    session: AsyncClientSession,
) -> tuple[list[FLSpielVoidedErgebnis], list[CustomObjectId]]:
    """Resolve one season's bracket and write back every fixture whose slots disagree.

    The whole season, not only what the changed match feeds, so the result does not depend on which
    edit triggered it and a second run writes nothing.
    """

    # Whole: a dropped fixture reads as a dangling source, and the bracket written back would be resolved from a
    # season with a hole in it.
    spiele_raw = await pull_whole_from_db(collection=spiele_collection, db_filter={"saison_id": saison_id}, session=session)

    spiele = FLSpielListAdapter.validate_python(spiele_raw)

    resolution = await _resolve_one_saison(
        teams_collection=teams_collection,
        saison_id=saison_id,
        rules=rules,
        spiele=spiele,
        session=session,
    )

    # Before the first write, so the whole transaction goes back: a resolution refused halfway would
    # leave the season part-advanced, which no later save reproduces and nothing reports as unfinished.
    refuse(find_advancement_occupancy_refusal(spiele, resolution.advancements))

    booked_again = referees_booked_again(season=spiele, rewrites=resolution.advancements)

    for advancement in resolution.advancements:
        # The result goes with the occupant: what was scored here
        # was scored by a team no longer in the fixture.
        await patch_one_in_db(
            collection=spiele_collection,
            db_filter={"_id": advancement.spiel_id},
            update={
                "$set": {
                    "team1": _stored_side(advancement.team1),
                    "team2": _stored_side(advancement.team2),
                    "ergebnis": None,
                    "elfmeterschiessen": None,
                    # Conditional, so only a no-show goes: `ausgefallen`, `annulliert` and `abgebrochen`
                    # name no side, so replacing an occupant leaves each of them true.
                    **({"sonderereignis": None} if advancement.voided_sonderereignis is not None else {}),
                }
            },
            session=session,
            expected_version=None,
            return_document=ReturnDocument.BEFORE,
        )

    return [report_rewrite(advancement) for advancement in resolution.advancements], booked_again


def report_rewrite(rewrite: SlotAdvancement | SpieltagRelease) -> FLSpielVoidedErgebnis:
    """One advancement or released side as the save and the preview record it -- the one mapping, so both judge and number alike."""

    return FLSpielVoidedErgebnis(
        spiel_id=rewrite.spiel_id,
        spiel_nr=rewrite.spiel_nr,
        voided_ergebnis=rewrite.voided_ergebnis,
        voided_elfmeterschiessen=rewrite.voided_elfmeterschiessen,
        voided_sonderereignis=rewrite.voided_sonderereignis,
    )


def _other_side(side: FLSpielSide) -> FLSpielSide:
    """The side facing `side`. One spelling, so the model and the `$set` cannot pair the two differently."""

    return "team2" if side == "team1" else "team1"


def apply_release_to_spiel(spiel: FLSpiel, release: SpieltagRelease) -> FLSpiel:
    """One fixture with the released side emptied.

    The preview's model; the write spells the same rule as a `$set`. The side left behind loses its
    goals too, scored against the team being removed.
    """

    other = _other_side(release.side)
    other_side: FLSpielTeamField | None = getattr(spiel, other)

    return spiel.model_copy(
        update={
            release.side: None,
            other: other_side.model_copy(update={"tore": None}) if other_side is not None else None,
            "ergebnis": None,
            "elfmeterschiessen": None,
            # Conditional, so only a no-show goes: the other events name no side. Read off the release
            # rather than off `spiel`, so the model and the `$set` cannot key on different facts.
            **({"sonderereignis": None} if release.voided_sonderereignis is not None else {}),
        }
    )


async def release_spieltag_sides(
    spiele_collection: AsyncCollection,
    # The slice the releases were judged on, which holds every fixture they empty as it stood.
    season: Sequence[FLSpiel],
    releases: Sequence[SpieltagRelease],
    session: AsyncClientSession,
) -> tuple[list[FLSpielVoidedErgebnis], list[CustomObjectId]]:
    """Empty each side another fixture gives up so a team can play this Spieltag.

    Inside the caller's transaction and before `advance_bracket_winners`, so the resolution sees the
    released state and can refill the slot.
    """

    booked_again = referees_booked_again(season=season, rewrites=releases)

    # Grouped, because a payload can field both clubs of one held fixture: a second `$set` would
    # create `team1.tore` under the null the first wrote -- `PathNotViable`, and the save falls. The
    # report stays per side, so the preview still names both.
    grouped: dict[CustomObjectId, list[SpieltagRelease]] = {}
    for release in releases:
        grouped.setdefault(release.spiel_id, []).append(release)

    for spiel_id, group in grouped.items():
        emptied = {release.side for release in group}
        changes: dict[str, Any] = {"ergebnis": None, "elfmeterschiessen": None}

        for release in group:
            changes[release.side] = None

            # Named, not re-read: reading the fixture again to strip one number would be a second
            # answer. Skipped where the counterpart is itself released -- `team1` beside
            # `team1.tore` in one `$set` is a conflicting path.
            other = _other_side(release.side)
            if release.other_side_present and other not in emptied:
                changes[f"{other}.tore"] = None

            if release.voided_sonderereignis is not None:
                changes["sonderereignis"] = None

        await patch_one_in_db(
            collection=spiele_collection,
            db_filter={"_id": spiel_id},
            update={"$set": changes},
            session=session,
            expected_version=None,
            return_document=ReturnDocument.BEFORE,
        )

    return [report_rewrite(release) for release in releases], booked_again


@dataclass(frozen=True, kw_only=True)
class SpielSaveCollections:
    """Every collection a fixture's save reads or writes, handed on whole so no caller can omit one."""

    spiele_collection: SpieleCollection
    teams_collection: TeamsCollection
    saisons_collection: SaisonsCollection
    saison_teams_collection: SaisonTeamsCollection
    spieltage_collection: SpieltageCollection
    spielorte_collection: SpielorteCollection
    schiedsrichter_collection: SchiedsrichterCollection
    spielberichte_collection: SpielberichteCollection
    aufstellungen_collection: AufstellungenCollection


SpielSaveHandles = Annotated[SpielSaveCollections, Depends()]


@dataclass(frozen=True)
class _JudgedSave:
    saison_id: str
    rules: FLSaisonRules
    season: list[FLSpiel]
    releases: list[SpieltagRelease]
    patched: FLSpiel
    anchored_referee: CustomObjectId | None
    membership: dict[CustomObjectId, SaisonMembership]


async def _judge_spiel_save(
    *,
    spiel_id: CustomObjectId,
    payload: FLPatchSpielDataPayload,
    collections: SpielSaveCollections,
    now: datetime,
    session: AsyncClientSession | None,
) -> _JudgedSave:
    """Judge this payload against the fixture's season, and compose the fixture it saves to.

    Every refusal is raised here, so the `dry_run` preview cannot succeed where the save is refused, and the
    normalisation after them composes from rows already judged. The `saison_id` read is what answers 404 for an id no
    fixture holds.
    """

    # `saison_id` alone: everything the judgement and the normalisation read comes from the season slice below.
    stored_raw = await pull_one_from_db(
        collection=collections.spiele_collection, db_filter={"_id": spiel_id}, projection={"saison_id": 1}, session=session
    )
    saison_id = str(stored_raw["saison_id"])

    # Through the session, though the read alone guards nothing: `activate_saison` anchors the fixtures of every season
    # it closes, so a rollover landing under this save conflicts with its write and the retry reads `past`. Ahead of
    # the normalisation because a forfeit is awarded from the rules rather than typed.
    saison_raw = await pull_one_from_db(
        collection=collections.saisons_collection, db_filter={"_id": saison_id}, projection=["rules", "status", "start_date"], session=session
    )
    rules = FLSaisonRules.model_validate(saison_raw["rules"])

    # Whole: a dropped fixture leaves `find_wiring_refusal` reporting a live `spiel_nr` as no such match, and
    # `judge_spieltag_occupancy` blind to a release it owes.
    season_raw = await pull_whole_from_db(collection=collections.spiele_collection, db_filter={"saison_id": saison_id}, session=session)

    season = FLSpielListAdapter.validate_python(season_raw)
    stored = stored_in_slice(spiel_id, season)

    # First: a finished season's record is closed, its bracket and its table included, so nothing about this payload is
    # worth judging further.
    refuse(find_saison_past_refusal(saison_status=str(saison_raw["status"])))

    # Before the bracket and the clubs: a season not yet started takes no result at all, whatever this one would wire.
    # A start moved under this judgement anchors every fixture of the season, this one included, so the two writes
    # conflict and the retry judges the moved start.
    started = has_started(start_date=str(saison_raw["start_date"]), today=clock.german_day(now))
    # What the save would store, composed once: the start rule judges it, and the write stores it.
    patched = apply_payload_to_spiel(stored, payload, rules, now=now)
    refuse(find_ergebnis_before_start_refusal(stored, patched, started=started))

    refuse(find_wiring_refusal(spiel_id, payload, season, number_of_gruppen=rules.number_of_gruppen))

    # Through the session, as every read here is: a fixture's save and a proposal's adoption judge inside their own
    # transaction. Neither writes a club's season row, so a club's exit conflicts with them by anchoring the season's
    # fixtures, which this save writes; the dry run reads outside a transaction.
    membership = await pull_saison_membership(saison_teams_collection=collections.saison_teams_collection, saison_id=saison_id, session=session)
    refuse(find_team_not_in_saison_refusal(spiel_id, payload, season, membership))

    # Before the occupancy judgement: a side that cannot be emptied is a fact about this fixture, where a clash is a
    # fact about its neighbours.
    refuse(find_result_removal_refusal(spiel_id, payload, season))

    verdict = judge_spieltag_occupancy(spiel_id, payload, season)
    refuse(verdict.refusal)

    # The session is what makes a matchday widened by a concurrent write visible.
    span = await pull_spieltag_span(spieltage_collection=collections.spieltage_collection, spieltag_id=stored.spieltag_id, session=session)

    # Read whatever the payload names, unchanged reference included: the booking rule judges the row each reference
    # names, and judges the reference alone where it is new or reopened.
    resolved = ResolvedReferences(
        spielort=await pull_booked_venue(
            spielorte_collection=collections.spielorte_collection,
            spielort_id=payload.spielort.spielort_id if payload.spielort is not None else None,
            session=session,
        ),
        schiedsrichter=await pull_booked_referee(
            schiedsrichter_collection=collections.schiedsrichter_collection,
            schiedsrichter_id=payload.schiedsrichter.schiedsrichter_id if payload.schiedsrichter is not None else None,
            session=session,
        ),
    )
    bookings = find_booking_refusal(spiel_id, payload, season, resolved, rules)

    # Read last, before the one rule it feeds: it spans every season's fixtures.
    booked = await pull_booked_slots(
        spiele_collection=collections.spiele_collection, spiel_id=spiel_id, claims=find_claims_made(stored, payload), session=session
    )
    refuse_faults(
        find_state_refusal(payload),
        find_eligibility_refusal(spiel_id, payload, season, membership),
        None if span is None else find_spiel_date_refusal(date=payload.date, spieltag_start=span.start, spieltag_end=span.end),
        bookings,
        # Behind the bookings, box by box: a venue or a referee whose booking is refused needs another row, whoever
        # else holds this one.
        tuple(
            clash
            for clash in find_clash_refusal(date=payload.date, time=payload.time, booked=booked)
            if all(booking.path != clash.path for booking in bookings)
        ),
    )

    return _JudgedSave(
        saison_id=saison_id,
        rules=rules,
        season=season,
        releases=verdict.releases,
        patched=patched,
        # Returned rather than left to the caller to derive, so every transaction judging here anchors what the two
        # rules above judged.
        anchored_referee=find_referee_to_anchor(stored, payload, rules),
        membership=membership,
    )


async def preview_spiel_save(
    *,
    spiel_id: CustomObjectId,
    payload: FLPatchSpielDataPayload,
    collections: SpielSaveCollections,
    spielbestaetigungen_collection: ReadCollection,
    now: datetime,
    session: AsyncClientSession,
) -> FLPatchSpielDataResponse:
    """What this payload would move, destroy and mail, judged against the season as it stands, written nowhere.

    The parties mailed are those the confirmation pass would tell of the change, and those a save lifting a call-off
    tells itself (`pull_lift_notices`).

    No transaction: a preview that took a write lock would be paying for a question. Read in a snapshot `session`
    instead, so a referee erased under it, rows and record in one write, is either named or reached by no row.
    """

    judged = await _judge_spiel_save(spiel_id=spiel_id, payload=payload, collections=collections, now=now, session=session)
    # The fixture's rows holding their party's question, as the pass's close reads them. Whole, as the pass judges
    # them: a row cut from the read is a mail the question would not name.
    rows = await pull_whole_from_db(
        collection=spielbestaetigungen_collection,
        db_filter={"spiel_id": spiel_id, **build_holding_filter()},
        projection=CLOSE_FIELDS,
        session=session,
    )
    austritte = {team_id: member.departed_from for team_id, member in judged.membership.items() if member.departed_from is not None}
    stored = stored_in_slice(spiel_id, judged.season).model_dump(context={"keep_oid": True})
    changed = judged.patched.model_dump(context={"keep_oid": True})
    told = parties_told_of_the_change(
        rows=rows, stored=stored, changed=changed, stored_austritte=austritte, changed_austritte=austritte, now=now
    )
    # The told clubs' seats in the same snapshot, which the pass mails through: a club holding no confirmed seat is told nothing.
    told_teams = [party["team_id"] for party in told if party["kind"] == "team"]
    seats = (
        await pull_whole_from_db(
            collection=collections.saison_teams_collection,
            db_filter={"saison_id": judged.saison_id, "team_id": {"$in": told_teams}},
            projection=["team_id", "kontakte"],
            session=session,
        )
        if told_teams
        else []
    )
    told = parties_mailed(told, kontakte={row["team_id"]: row.get("kontakte") for row in seats})
    # And those the save's own notice tells, read as the save reads them, each party once.
    if lifts_a_call_off(stored=stored, changed=changed, now=now):
        lifted = await pull_lift_notices(
            spiel_id=spiel_id,
            spiel=changed,
            collections=collections,
            spielbestaetigungen_collection=spielbestaetigungen_collection,
            session=session,
        )
        told = list({party_key(party): party for party in [*told, *(notice.party for notice in lifted)]}.values())
    names = await pull_party_names(
        parties=told,
        team_names={team_id: member.name for team_id, member in judged.membership.items()},
        schiedsrichter_collection=collections.schiedsrichter_collection,
        session=session,
    )
    advanced_to, released_sides = await preview_bracket_after_patch(
        teams_collection=collections.teams_collection,
        saison_id=judged.saison_id,
        rules=judged.rules,
        season=judged.season,
        patched=judged.patched,
        releases=judged.releases,
    )

    return FLPatchSpielDataResponse(
        advanced_to=[advancement.spiel_nr for advancement in advanced_to],
        released_sides=[release.spiel_nr for release in released_sides],
        voided_ergebnisse=voided_ergebnisse_of([*advanced_to, *released_sides]),
        version=judged.patched.version,
        recipients=recipients_named(told, names=names),
    )


async def pull_lift_notices(
    *,
    spiel_id: CustomObjectId,
    spiel: Mapping[str, Any],
    collections: SpielSaveCollections,
    spielbestaetigungen_collection: ReadCollection,
    session: AsyncClientSession,
) -> list[LiftNotice]:
    """Every notice a save lifting the call-off of `spiel` owes and has not owed yet, the one read of the save and its dry run.

    The mailboxes the call-off's own mails went to, read off those mails, for the parties still `spiel`'s
    (`lift_notices_of`). Shared, so the save's question names exactly whom the save mails.
    """

    rows = await pull_whole_from_db(
        collection=spielbestaetigungen_collection,
        db_filter={"spiel_id": spiel_id, "closed.reason": "cancelled"},
        projection={"_id": 1, "party": 1},
        session=session,
    )
    if not rows:
        return []

    # The fixtures' own database handle, as `record_act` reaches the action log, so the save takes no dependency of its own.
    outbox_collection = collections.spiele_collection.database[Collection.OUTBOX]
    told = await pull_whole_from_db(
        collection=outbox_collection,
        db_filter=build_call_off_told_filter([row["_id"] for row in rows]),
        projection={"_id": 0, "to": 1, "reference": 1, "team": 1},
        session=session,
    )
    parties = {row["_id"]: row["party"] for row in rows}
    referee_ids = sorted(
        {party["schiedsrichter_id"] for party in (parties[mail["reference"]["id"]] for mail in told) if party["kind"] == "schiedsrichter"},
        key=str,
    )
    referees = (
        await pull_whole_from_db(
            collection=collections.schiedsrichter_collection,
            db_filter={"_id": {"$in": referee_ids}},
            projection=["kontakt.email"],
            session=session,
        )
        if referee_ids
        else []
    )
    notices = lift_notices_of(
        told=told, parties=parties, referee_addresses={referee["_id"]: referee["kontakt"]["email"] for referee in referees}, spiel=spiel
    )
    if not notices:
        return []

    # A notice owed already, by this save's replay or an earlier lift, is owed nothing again, as `enqueue_mails` judges.
    owed = await pull_whole_from_db(
        collection=outbox_collection,
        db_filter={"key": {"$in": [notice.key for notice in notices]}},
        projection={"_id": 0, "key": 1},
        session=session,
    )
    stored_keys = {row["key"] for row in owed}

    return [notice for notice in notices if notice.key not in stored_keys]


async def tell_a_lifted_call_off(
    *,
    spiel_id: CustomObjectId,
    stored: Mapping[str, Any],
    collections: SpielSaveCollections,
    spielbestaetigungen_collection: ReadCollection,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Owe each mailbox a call-off of this fixture told the notice that it takes place after all, where the save lifted it.

    `stored` is the fixture as read before the save. The call-off closed the rows it told about, and the mint asks nobody
    about a fixture on its own day, so this save is the one write left to tell them.
    """

    (saved,) = await pull_named_spiele(
        spiele_collection=collections.spiele_collection, db_filter={"_id": spiel_id}, projection=JUDGED_SPIEL_FIELDS, session=session
    )
    if not lifts_a_call_off(stored=stored, changed=saved, now=now):
        return

    notices = await pull_lift_notices(
        spiel_id=spiel_id, spiel=saved, collections=collections, spielbestaetigungen_collection=spielbestaetigungen_collection, session=session
    )
    referee_ids = sorted({notice.party["schiedsrichter_id"] for notice in notices if notice.party["kind"] == "schiedsrichter"}, key=str)
    if referee_ids:
        # The referees whose addresses were read, so an erasure or an address moved beside this save conflicts with it
        # rather than leaving the address it left told.
        await anchor_the_referees_told(
            schiedsrichter_collection=collections.schiedsrichter_collection, schiedsrichter_ids=referee_ids, session=session
        )

    data = reinstated_notice_of(saved)
    await enqueue_mails(
        outbox_collection=collections.spiele_collection.database[Collection.OUTBOX],
        session=session,
        mails=[notice.owed(data) for notice in notices],
        now=now,
    )


async def _hold_the_read_version(
    *,
    spiel_id: CustomObjectId,
    stored: FLSpiel,
    payload: FLPatchSpielDataPayload,
    collections: SpielSaveCollections,
    session: AsyncClientSession,
) -> None:
    """Refuse a save on a `version` the fixture has moved past, where the save writes no field of the fixture itself.

    The version off this transaction's read, held by the anchor: a rival save committing since conflicts with it, and
    the retry reads the version that save left.
    """

    await anchor_in_db(collection=collections.spiele_collection, db_filter={"_id": spiel_id}, session=session)
    refuse(find_stale_save_refusal({VERSION_FIELD: stored.version}, version=payload.version))


async def _save_moving_nothing(
    *,
    spiel_id: CustomObjectId,
    stored: FLSpiel,
    # The clubs the stored fixture fields, which the save leaves.
    sides: Mapping[FLSpielSide, Any],
    payload: FLPatchSpielDataPayload,
    collections: SpielSaveCollections,
    adopts_bericht: int | None,
    session: AsyncClientSession,
) -> FLPatchSpielDataResponse:
    """A save whose fixture write would store what stands: judged as the write would be, and the report's stamp alone written.

    Refused where the fixture's write would be: on a `version` the fixture has moved past, and on results it names that
    no save deletes. Refused too where it asks a stamp that matches nothing, since it would then answer a save that did
    nothing at all.
    """

    await _hold_the_read_version(spiel_id=spiel_id, stored=stored, payload=payload, collections=collections, session=session)
    refuse(find_voided_ergebnisse_refusal(confirmed=payload.voided_ergebnisse, voided=[]))

    if adopts_bericht is not None:
        stamped = await stamp_the_adoption(
            spielberichte_collection=collections.spielberichte_collection,
            spiel_id=spiel_id,
            version=adopts_bericht,
            sides=sides,
            session=session,
        )
        # The report moved since the editor read it: its reload shows what the referee wrote.
        if not stamped:
            raise APIError(HTTPStatus.CONFLICT, Code.VERSION_STALE)

    return FLPatchSpielDataResponse(advanced_to=[], released_sides=[], voided_ergebnisse=[], version=stored.version, recipients=None)


async def _bracket_moves(judged: _JudgedSave, *, collections: SpielSaveCollections, session: AsyncClientSession) -> bool:
    """Whether resolving the season's bracket as it stands would rewrite any fixture: the advancement's own resolution."""

    resolution = await _resolve_one_saison(
        teams_collection=collections.teams_collection, saison_id=judged.saison_id, rules=judged.rules, spiele=judged.season, session=session
    )

    return bool(resolution.advancements)


async def save_spiel_in_session(
    *,
    spiel_id: CustomObjectId,
    payload: FLPatchSpielDataPayload,
    collections: SpielSaveCollections,
    adopts_bericht: int | None,
    # The request's clock, which judges the fixture played or still to come.
    now: datetime,
    # The act another route saves a fixture under, which records this one save; `None` for the save's own.
    act: FLAction | None = None,
    session: AsyncClientSession,
) -> FLPatchSpielDataResponse:
    """Save one fixture wholesale inside the caller's transaction and resolve its season's bracket.

    With `adopts_bericht` the fixture's report is stamped adopted where its document still stands at that version about
    the clubs the save leaves; a miss refuses nothing where the fixture moved, and refuses a save moving nothing else.
    """

    judged = await _judge_spiel_save(spiel_id=spiel_id, payload=payload, collections=collections, now=now, session=session)
    stored = stored_in_slice(spiel_id, judged.season)

    # From the normalised fixture, with keys off the payload's field set: keys off the fixture would put `saison_id`,
    # `saison_phase`, `spiel_nr` and `spieltag_id` in the `$set`.
    written = {*SPIEL_PATCH_WRITTEN_FIELDS, "ergebnis"}
    document = judged.patched.model_dump(context={"keep_oid": True}, include=written)

    # The fixture's one count moves for a change alone: a save storing what stands, as an adoption of the result its
    # fields already hold, raises no version that would refuse every other open editor, and the Protokoll records no
    # change nobody made. Only where resolving the bracket would move nothing either, as the dry run resolves it: on a
    # stale bracket it names results the resolution voids, and a save skipping it would refuse their confirmation.
    unchanged = document == stored.model_dump(context={"keep_oid": True}, include=written)
    if unchanged and not judged.releases and not await _bracket_moves(judged, collections=collections, session=session):
        return await _save_moving_nothing(
            spiel_id=spiel_id,
            stored=stored,
            sides=sides_of(document),
            payload=payload,
            collections=collections,
            adopts_bericht=adopts_bericht,
            session=session,
        )

    if unchanged:
        # On a stale bracket the save runs the release and the resolution alone: the fixture's own write and its Protokoll
        # row would raise its version and record a change nobody made.
        await _hold_the_read_version(spiel_id=spiel_id, stored=stored, payload=payload, collections=collections, session=session)
    else:
        await patch_one_in_db(
            collection=collections.spiele_collection,
            db_filter={"_id": spiel_id},
            update={"$set": document},
            expected_version=payload.version,
            session=session,
            return_document=ReturnDocument.BEFORE,
        )
        # A match to come holds no entry naming nobody: a re-dating that puts a played match back among those to come
        # drops them from its line-ups, as `apply_payload_to_spiel` drops such a booking.
        if is_played(date=stored.date, time=stored.time, now=now) and not is_played(
            date=judged.patched.date, time=judged.patched.time, now=now
        ):
            await drop_nameless_entries(aufstellungen_collection=collections.aufstellungen_collection, spiel_id=spiel_id, session=session)

        # Split on the stored result, so the Protokoll tells a result from a re-dating without holding either value.
        ergebnis_moved = judged.patched.ergebnis != stored.ergebnis
        await record_act(
            collection=collections.spiele_collection,
            action=act or ("spiel.ergebnis_changed" if ergebnis_moved else "spiel.changed"),
            record_id=spiel_id,
            saison_id=judged.saison_id,
            spiel_nr=judged.patched.spiel_nr,
            session=session,
        )

    # Before the resolution: a slot this release opens can be refilled by that same resolution, and the reverse order
    # would leave the season one pass behind.
    released_sides, booked_again_by_the_release = await release_spieltag_sides(
        spiele_collection=collections.spiele_collection, season=judged.season, releases=judged.releases, session=session
    )

    advanced_to, booked_again_by_the_resolution = await advance_bracket_winners(
        spiele_collection=collections.spiele_collection,
        teams_collection=collections.teams_collection,
        saison_id=judged.saison_id,
        rules=judged.rules,
        session=session,
    )

    # Here, in the transaction deleting them and after both rewrites: a result another write entered or changed since the
    # dry run asked is refused rather than deleted unasked, and the whole save goes back with the refusal.
    voided_ergebnisse = voided_ergebnisse_of([*advanced_to, *released_sides])
    refuse(find_voided_ergebnisse_refusal(confirmed=payload.voided_ergebnisse, voided=voided_ergebnisse))

    # The referee's erasure, their retirement and a rival save booking them at the same hour each judge fixtures and write
    # none of this save's, so only a write to the referee's row puts what this save judged in their write sets. A venue
    # takes no anchor: a retirement or a second booking landing beside the save leaves a fault the Übersicht names.
    for schiedsrichter_id in (judged.anchored_referee, *booked_again_by_the_release, *booked_again_by_the_resolution):
        if schiedsrichter_id is not None:
            await anchor_a_booked_referee(
                schiedsrichter_collection=collections.schiedsrichter_collection, schiedsrichter_id=schiedsrichter_id, session=session
            )

    # After the resolution, which can re-field this fixture's sides and raise its version again.
    saved = await pull_one_from_db(
        collection=collections.spiele_collection,
        db_filter={"_id": spiel_id},
        projection={"team1.team_id": 1, "team2.team_id": 1, VERSION_FIELD: 1},
        session=session,
    )

    # Here and with the session, never after the commit or off it: a save refused or rolled back stamps nothing.
    if adopts_bericht is not None:
        await stamp_the_adoption(
            spielberichte_collection=collections.spielberichte_collection,
            spiel_id=spiel_id,
            version=adopts_bericht,
            sides=sides_of(saved),
            session=session,
        )

    return FLPatchSpielDataResponse(
        advanced_to=[advancement.spiel_nr for advancement in advanced_to],
        released_sides=[release.spiel_nr for release in released_sides],
        voided_ergebnisse=voided_ergebnisse,
        version=saved[VERSION_FIELD],
        recipients=None,
    )
