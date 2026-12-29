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
from app.api.spielberichte.crud import stamp_the_decision
from app.api.spielberichte.services import sides_of
from app.api.spielbestaetigungen.crud import owe_the_told_notices_in_session, pull_told_spiele
from app.api.spielbestaetigungen.services import (
    CLOSE_FIELDS,
    austritte_of,
    build_held_filter,
    changes_keyed_by_version,
    kostenbeitrag_data_of,
    settled_share_of,
    teams_asked_as_it_stands,
)
from app.api.spiele.schemas import (
    SPIEL_PATCH_WRITTEN_FIELDS,
    FLBracketFault,
    FLPatchSpielDataPayload,
    FLPatchSpielDataResponse,
    FLSpiel,
    FLSpielCommon,
    FLSpielJoinedAdmin,
    FLSpielJoinedInternal,
    FLSpielListAdapter,
    FLSpielQuelleGruppe,
    FLSpielSlotHolder,
    FLSpielSlotHolderListAdapter,
    FLSpielTeamField,
    FLSpielVoidedErgebnis,
    is_played,
    team_id_of,
)
from app.api.spiele.services import (
    BookedSchiedsrichter,
    BookedSlot,
    BookedSpielort,
    BracketResolution,
    ResolvedReferences,
    SaisonMembership,
    SlotAdvancement,
    SlotClaim,
    SpieltagRelease,
    apply_payload_to_spiel,
    award_notices_of,
    brings_a_declared_loss,
    build_slot_holder_filter,
    build_spiele_pipeline,
    club_mails,
    find_advancement_occupancy_refusal,
    find_booking_refusal,
    find_claims_made,
    find_clash_refusal,
    find_departed_occupants,
    find_double_bookings,
    find_double_entries,
    find_eligibility_refusal,
    find_ergebnis_before_start_refusal,
    find_ergebnis_removal_refusal,
    find_missing_elfmeterschiessen_refusal,
    find_retired_bookings,
    find_schiedsrichter_to_anchor,
    find_slot_claims,
    find_spiel_date_refusal,
    find_state_refusal,
    find_team_not_in_saison_refusal,
    find_voided_ergebnisse_refusal,
    find_wiring_refusal,
    judge_spieltag_occupancy,
    reopens,
    resolve_bracket,
    slots_booked_against,
    stored_in_slice,
    voided_ergebnisse_of,
    voided_notices_of,
)
from app.api.teams.schemas import FLTeamListAdapter
from app.api.teams.services import ZERO_STATISTIK, build_statistik_by_team, build_team_pipeline, offered_gruppen
from app.api.teams.tabelle import DecidedTabelle, build_decided_tabellen
from app.core import clock
from app.core.codes import Code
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
    OutboxCollection,
    SaisonsCollection,
    SaisonTeamsCollection,
    SchiedsrichterCollection,
    SpielberichteCollection,
    SpielbestaetigungenReadCollection,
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
from app.shared.schemas.literals import SIDES, FLGruppenNames, FLSpielSide


async def _resolve_one_saison(
    teams_collection: ReadCollection,
    saison_id: str,
    rules: FLSaisonRules,
    spiele: Sequence[FLSpielCommon],
    session: AsyncClientSession | None = None,
) -> BracketResolution:
    """One season's bracket resolved against its own standings."""

    referenced_gruppen: set[FLGruppenNames] = {
        quelle.gruppe for spiel in spiele for quelle in (spiel.team1_quelle, spiel.team2_quelle) if isinstance(quelle, FLSpielQuelleGruppe)
    }

    # The groups the season runs alone: the walk reads a reference to a group handed no standing as
    # wiring the save refuses, where a standing built for one would have it report a table too short.
    gruppen_to_decide = referenced_gruppen & set(offered_gruppen(rules.number_of_gruppen))

    tabellen: Mapping[FLGruppenNames, DecidedTabelle] = {}
    if gruppen_to_decide:
        # The Tabelle's own pipeline, so the bracket ranks the clubs the site's table ranks, `include_inactive` default so
        # a club that table withholds holds no placing; no `GERMAN_COLLATION`, whose order reaches nobody here.
        teams_raw = await aggregate_many_from_db(
            collection=teams_collection, pipeline=build_team_pipeline(saison_id=saison_id), session=session
        )

        # The group phase alone: a head-to-head drawn from playoff matches would break a tie on
        # results those points never saw. It is also the scope the figures below are derived at.
        gruppenphase = [spiel for spiel in spiele if spiel.saison_phase == "gruppenphase"]

        # From the fixtures argued, never re-read: the preview hands in a season this collection does not hold yet.
        by_team = build_statistik_by_team(gruppenphase, rules)

        tabellen = build_decided_tabellen(
            teams=FLTeamListAdapter.validate_python([{**team, "statistik": by_team.get(team["_id"], ZERO_STATISTIK)} for team in teams_raw]),
            spiele=gruppenphase,
            rules=rules,
            gruppen=gruppen_to_decide,
        )

    return resolve_bracket(spiele, tabellen)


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
    """Every derived fault in one season, judged over the fixtures the caller read, so a page shows both off one read."""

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
            retired_spielorte=await _retirement_days(
                spielorte_collection, {spiel.spielort.spielort_id for spiel in spiele if spiel.spielort is not None}
            ),
            retired_schiedsrichter=await _retirement_days(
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
    """Every fixture of any season that may hold one of `claims`' rows within the buffer."""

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
    """Every other fixture's booking one of `claims` meets, `claims` being the caller's choice."""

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
    """Which teams hold a row for this season, under which name and from which day each is out, a retired club's included."""

    rows = await pull_whole_from_db(
        collection=saison_teams_collection,
        db_filter={"saison_id": saison_id},
        projection=MEMBERSHIP_FIELDS,
        session=session,
    )

    return {row["team_id"]: membership_of(row) for row in rows}


def departures_of(membership: Mapping[CustomObjectId, SaisonMembership]) -> dict[CustomObjectId, str]:
    """Each club out of the season and its exit day, as the close judges a row by."""

    return {team_id: member.departed_from for team_id, member in membership.items() if member.departed_from is not None}


class SpieltagSpan(NamedTuple):
    start: str | None
    end: str | None


async def pull_spieltag_span(
    *,
    spieltage_collection: ReadCollection,
    spieltag_id: CustomObjectId,
    session: AsyncClientSession | None = None,
) -> SpieltagSpan | None:
    """The matchday's own days, both null while it is undated, or `None`, never a 404, where the id names no matchday."""

    row = await spieltage_collection.find_one({"_id": spieltag_id}, {"start": 1, "end": 1}, session=session)
    if row is None:
        return None

    # Raw, never through `str()`: a drawn matchday stores a null span, and "None" sorts above every
    # date, so a stringified one would refuse every fixture the season drew.
    return SpieltagSpan(start=row["start"], end=row["end"])


async def pull_booked_spielort(
    spielorte_collection: ReadCollection,
    spielort_id: CustomObjectId | None,
    session: AsyncClientSession | None = None,
) -> BookedSpielort | None:
    """The venue this payload's reference names, or `None`, never a 404, for no reference and for one naming no row."""

    if spielort_id is None:
        return None

    row = await spielorte_collection.find_one({"_id": spielort_id}, {"inactive_since": 1}, session=session)
    if row is None:
        return None

    return BookedSpielort(inactive_since=row["inactive_since"])


# What the booking judges of a referee's row, so every read judging one projects the same.
BOOKED_SCHIEDSRICHTER_FIELDS: Final = ["inactive_since", "einwilligung.confirmed_at", "team_id", "schein_expires_on"]


def booked_schiedsrichter_of(row: Mapping[str, Any]) -> BookedSchiedsrichter:
    """A referee's row read through `BOOKED_SCHIEDSRICHTER_FIELDS`, as the booking judges it."""

    return BookedSchiedsrichter(
        inactive_since=row["inactive_since"],
        confirmed=is_confirmed(row.get("einwilligung")),
        team_id=row["team_id"],
        schein_expires_on=row["schein_expires_on"],
    )


async def pull_booked_schiedsrichter(
    schiedsrichter_collection: ReadCollection,
    schiedsrichter_id: CustomObjectId | None,
    session: AsyncClientSession | None = None,
) -> BookedSchiedsrichter | None:
    """The referee this payload's reference names, or `None` for no reference and for one naming no row."""

    if schiedsrichter_id is None:
        return None

    row = await schiedsrichter_collection.find_one({"_id": schiedsrichter_id}, BOOKED_SCHIEDSRICHTER_FIELDS, session=session)
    if row is None:
        return None

    return booked_schiedsrichter_of(row)


async def anchor_a_booked_schiedsrichter(
    *,
    schiedsrichter_collection: AsyncCollection,
    schiedsrichter_id: CustomObjectId,
    # Required: the anchor below is what closes the race.
    session: AsyncClientSession,
) -> None:
    """Put a write booking this referee in the write set of the retirement and the erasure, which both write this row."""

    await anchor_in_db(
        collection=schiedsrichter_collection,
        db_filter={"_id": schiedsrichter_id},
        session=session,
    )


def schiedsrichter_booked_again[Rewrite: (SlotAdvancement, SpieltagRelease)](
    *,
    saison: Sequence[FLSpiel],
    rewrites: Sequence[Rewrite],
) -> list[CustomObjectId]:
    """Every referee a rewrite books afresh by reopening their fixture, a rewrite keeping the booking it finds."""

    by_id = {spiel.id: spiel for spiel in saison}
    booked_again: list[CustomObjectId] = []

    for rewrite in rewrites:
        stored = by_id[rewrite.spiel_id]
        # The result goes and only a forfeit goes with it: a cancellation names no side and survives, so a
        # called-off fixture stays out of those still to be played.
        reopened = reopens(stored, ergebnis=None, sonderereignis=None if rewrite.voided_sonderereignis is not None else stored.sonderereignis)

        # A lifted forfeit claims its slot again even on a fixture that stays unplayed, which `spiel_double_booked` judges.
        if not reopened and rewrite.voided_sonderereignis is None:
            continue

        if stored.schiedsrichter is not None and stored.schiedsrichter.schiedsrichter_id is not None:
            booked_again.append(stored.schiedsrichter.schiedsrichter_id)

    return booked_again


class BracketPreview(NamedTuple):
    advanced_to: list[FLSpielVoidedErgebnis]
    released_sides: list[FLSpielVoidedErgebnis]


async def preview_bracket_after_patch(
    teams_collection: ReadCollection,
    saison_id: str,
    rules: FLSaisonRules,
    saison: Sequence[FLSpiel],
    patched: FLSpiel,
    releases: Sequence[SpieltagRelease],
) -> BracketPreview:
    """What saving this payload would move and destroy, writing nothing, the releases substituted first as the save applies them."""

    substituted = {patched.id: patched}
    for release in releases:
        current = substituted.get(release.spiel_id) or next(spiel for spiel in saison if spiel.id == release.spiel_id)
        substituted[release.spiel_id] = apply_release_to_spiel(current, release)

    would_hold = [substituted.get(spiel.id, spiel) for spiel in saison]
    resolution = await _resolve_one_saison(
        teams_collection=teams_collection,
        saison_id=saison_id,
        rules=rules,
        spiele=would_hold,
    )

    # Raised here as well as at the save, so the preview cannot report a resolution the save refuses:
    # the rail would then invite an edit that 409s on the button beside it.
    refuse(find_advancement_occupancy_refusal(would_hold, resolution.advancements))

    return BracketPreview(
        advanced_to=[report_rewrite(advancement) for advancement in resolution.advancements],
        released_sides=[report_rewrite(release) for release in releases],
    )


def _stored_side(side: FLSpielTeamField | None) -> Mapping[str, Any] | None:
    """One resolved side as the document stores it; `include` is `FLSpielTeamField`'s field set, so no join can denormalise into it."""

    if side is None:
        return None

    return side.model_dump(include=set(FLSpielTeamField.model_fields))


async def advance_bracket_winners(
    spiele_collection: AsyncCollection,
    teams_collection: AsyncCollection,
    saison_id: str,
    rules: FLSaisonRules,
    session: AsyncClientSession,
) -> tuple[list[FLSpielVoidedErgebnis], list[CustomObjectId]]:
    """Resolve the whole season's bracket and write back every fixture whose slots disagree, so a second run writes nothing."""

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

    booked_again = schiedsrichter_booked_again(saison=spiele, rewrites=resolution.advancements)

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
                    # Conditional, so only a forfeit goes: `ausgefallen`, `annulliert` and `abgebrochen`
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
    """One advancement or released side as a voided result's report."""

    return FLSpielVoidedErgebnis(
        spiel_id=rewrite.spiel_id,
        spiel_nr=rewrite.spiel_nr,
        voided_ergebnis=rewrite.voided_ergebnis,
        voided_elfmeterschiessen=rewrite.voided_elfmeterschiessen,
        voided_sonderereignis=rewrite.voided_sonderereignis,
    )


def _other_side(side: FLSpielSide) -> FLSpielSide:
    """The side facing `side`."""

    # One spelling, so the model and the `$set` cannot pair the two differently.
    return "team2" if side == "team1" else "team1"


def apply_release_to_spiel(spiel: FLSpiel, release: SpieltagRelease) -> FLSpiel:
    """One fixture with the released side emptied and the other's goals too, the preview's model of the write's `$set`."""

    other = _other_side(release.side)
    other_side: FLSpielTeamField | None = getattr(spiel, other)

    return spiel.model_copy(
        update={
            release.side: None,
            other: other_side.model_copy(update={"tore": None}) if other_side is not None else None,
            "ergebnis": None,
            "elfmeterschiessen": None,
            # Conditional, so only a forfeit goes: the other events name no side. Read off the release
            # rather than off `spiel`, so the model and the `$set` cannot key on different facts.
            **({"sonderereignis": None} if release.voided_sonderereignis is not None else {}),
        }
    )


async def release_spieltag_sides(
    spiele_collection: AsyncCollection,
    # The slice the releases were judged on, which holds every fixture they empty as it stood.
    saison: Sequence[FLSpiel],
    releases: Sequence[SpieltagRelease],
    session: AsyncClientSession,
) -> tuple[list[FLSpielVoidedErgebnis], list[CustomObjectId]]:
    """Empty each side another fixture gives up so a team can play this Spieltag, inside the caller's transaction."""

    booked_again = schiedsrichter_booked_again(saison=saison, rewrites=releases)

    # Grouped, since a payload can field both clubs of one held fixture, and a second `$set` would create `team1.tore`
    # under the null the first wrote, `PathNotViable`; the report stays per side.
    grouped: dict[CustomObjectId, list[SpieltagRelease]] = {}
    for release in releases:
        grouped.setdefault(release.spiel_id, []).append(release)

    for spiel_id, group in grouped.items():
        emptied = {release.side for release in group}
        changes: dict[str, Any] = {"ergebnis": None, "elfmeterschiessen": None}

        for release in group:
            changes[release.side] = None

            # Named, not re-read, and skipped where the counterpart is itself released: `team1` beside `team1.tore` in
            # one `$set` is a conflicting path.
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
    # Read for whom the save mails, and written with the notices the save owes the parties told and not asked since.
    spielbestaetigungen_collection: SpielbestaetigungenReadCollection
    outbox_collection: OutboxCollection


SpielSaveHandles = Annotated[SpielSaveCollections, Depends()]


@dataclass(frozen=True)
class _JudgedSave:
    saison_id: str
    rules: FLSaisonRules
    saison: list[FLSpiel]
    releases: list[SpieltagRelease]
    patched: FLSpiel
    anchored_schiedsrichter: CustomObjectId | None
    membership: dict[CustomObjectId, SaisonMembership]
    # Whether the saved day lies past its matchday's end, which the save then moves to it.
    outlasts_spieltag: bool


async def _judge_spiel_save(
    *,
    spiel_id: CustomObjectId,
    payload: FLPatchSpielDataPayload,
    collections: SpielSaveCollections,
    now: datetime,
    session: AsyncClientSession | None,
) -> _JudgedSave:
    """Judge this payload and compose the fixture it saves to, raising every refusal here so the dry run passes only where the save does."""

    # `saison_id` alone, and the 404 for an id no fixture holds: the rest comes from the season slice below.
    stored_raw = await pull_one_from_db(
        collection=collections.spiele_collection, db_filter={"_id": spiel_id}, projection={"saison_id": 1}, session=session
    )
    saison_id = str(stored_raw["saison_id"])

    # Through the session, though the read alone guards nothing: `activate_saison` anchors the fixtures of every season
    # it closes, so a rollover landing under this save conflicts with its write and the retry reads `past`. Ahead of
    # the normalisation because a forfeit is awarded from the rules rather than typed.
    saison_raw = await pull_one_from_db(
        collection=collections.saisons_collection,
        db_filter={"_id": saison_id},
        projection=["rules", "status", "start_date", "end_date"],
        session=session,
    )
    rules = FLSaisonRules.model_validate(saison_raw["rules"])

    # Whole: a dropped fixture leaves `find_wiring_refusal` reporting a live `spiel_nr` as no such match, and
    # `judge_spieltag_occupancy` blind to a release it owes.
    spiele_raw = await pull_whole_from_db(collection=collections.spiele_collection, db_filter={"saison_id": saison_id}, session=session)

    saison = FLSpielListAdapter.validate_python(spiele_raw)
    stored = stored_in_slice(spiel_id, saison)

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

    refuse(find_wiring_refusal(spiel_id, payload, saison, number_of_gruppen=rules.number_of_gruppen))

    # Through the session, as every read here is, a club's exit conflicting with this save by anchoring the season's
    # fixtures, since a save writes a club's season row only as the anchor of the mails it owes.
    membership = await pull_saison_membership(saison_teams_collection=collections.saison_teams_collection, saison_id=saison_id, session=session)
    refuse(find_team_not_in_saison_refusal(spiel_id, payload, saison, membership))

    # Before the occupancy judgement: a side that cannot be emptied is a fact about this fixture, where a clash is a
    # fact about its neighbours.
    refuse(find_ergebnis_removal_refusal(spiel_id, payload, saison))

    verdict = judge_spieltag_occupancy(spiel_id, payload, saison)
    refuse(verdict.refusal)

    # The session is what makes a matchday re-dated by a concurrent write visible.
    span = await pull_spieltag_span(spieltage_collection=collections.spieltage_collection, spieltag_id=stored.spieltag_id, session=session)

    # Read whatever the payload names, unchanged reference included: the booking rule judges the row each reference
    # names, and judges the reference alone where it is new or reopened.
    resolved = ResolvedReferences(
        spielort=await pull_booked_spielort(
            spielorte_collection=collections.spielorte_collection,
            spielort_id=payload.spielort.spielort_id if payload.spielort is not None else None,
            session=session,
        ),
        schiedsrichter=await pull_booked_schiedsrichter(
            schiedsrichter_collection=collections.schiedsrichter_collection,
            schiedsrichter_id=payload.schiedsrichter.schiedsrichter_id if payload.schiedsrichter is not None else None,
            session=session,
        ),
    )
    bookings = find_booking_refusal(spiel_id, payload, saison, resolved, rules, today=clock.german_day(now))

    # Read last, before the one rule it feeds: it spans every season's fixtures.
    booked = await pull_booked_slots(
        spiele_collection=collections.spiele_collection, spiel_id=spiel_id, claims=find_claims_made(stored, payload), session=session
    )
    refuse_faults(
        find_state_refusal(payload),
        find_missing_elfmeterschiessen_refusal(patched, rules),
        find_eligibility_refusal(spiel_id, payload, saison, membership),
        None if span is None else find_spiel_date_refusal(date=payload.date, spieltag_start=span.start, saison_end=str(saison_raw["end_date"])),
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
        saison=saison,
        releases=verdict.releases,
        patched=patched,
        # Returned rather than left to the caller to derive, so every transaction judging here anchors what the two
        # rules above judged.
        anchored_schiedsrichter=find_schiedsrichter_to_anchor(stored, payload, rules),
        membership=membership,
        outlasts_spieltag=span is not None and span.end is not None and payload.date is not None and payload.date > span.end,
    )


async def preview_spiel_save(
    *,
    spiel_id: CustomObjectId,
    payload: FLPatchSpielDataPayload,
    collections: SpielSaveCollections,
    now: datetime,
    # A snapshot, never a transaction: a preview that took a write lock would be paying for a question.
    session: AsyncClientSession,
) -> FLPatchSpielDataResponse:
    """What this payload would move and destroy, judged against the season as it stands, written nowhere."""

    judged = await _judge_spiel_save(spiel_id=spiel_id, payload=payload, collections=collections, now=now, session=session)
    bracket = await preview_bracket_after_patch(
        teams_collection=collections.teams_collection,
        saison_id=judged.saison_id,
        rules=judged.rules,
        saison=judged.saison,
        patched=judged.patched,
        releases=judged.releases,
    )

    return FLPatchSpielDataResponse(
        advanced_to=[advancement.spiel_nr for advancement in bracket.advanced_to],
        released_sides=[release.spiel_nr for release in bracket.released_sides],
        voided_ergebnisse=voided_ergebnisse_of([*bracket.advanced_to, *bracket.released_sides]),
        version=judged.patched.version,
    )


async def _hold_the_read_version(
    *,
    spiel_id: CustomObjectId,
    stored: FLSpiel,
    payload: FLPatchSpielDataPayload,
    collections: SpielSaveCollections,
    session: AsyncClientSession,
) -> None:
    """Refuse a save on a `version` the fixture has moved past where it writes no field of the fixture, the anchor holding the read."""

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
    """A save storing what stands, refused as its write would be or where its stamp matches nothing, writing the stamp alone."""

    await _hold_the_read_version(spiel_id=spiel_id, stored=stored, payload=payload, collections=collections, session=session)
    refuse(find_voided_ergebnisse_refusal(confirmed=payload.voided_ergebnisse, voided=[]))

    if adopts_bericht is not None:
        stamped = await stamp_the_decision(
            spielberichte_collection=collections.spielberichte_collection,
            spiel_id=spiel_id,
            version=adopts_bericht,
            sides=sides,
            session=session,
        )
        # The report moved since the editor read it: its reload shows what the referee wrote.
        if not stamped:
            raise APIError(HTTPStatus.CONFLICT, Code.VERSION_STALE)

    return FLPatchSpielDataResponse(advanced_to=[], released_sides=[], voided_ergebnisse=[], version=stored.version)


async def _bracket_moves(judged: _JudgedSave, *, collections: SpielSaveCollections, session: AsyncClientSession) -> bool:
    """Whether resolving the season's bracket as it stands would rewrite any fixture: the advancement's own resolution."""

    resolution = await _resolve_one_saison(
        teams_collection=collections.teams_collection, saison_id=judged.saison_id, rules=judged.rules, spiele=judged.saison, session=session
    )

    return bool(resolution.advancements)


async def _owe_the_result_notices(
    *,
    judged: _JudgedSave,
    stored: FLSpiel,
    voided: Sequence[FLSpielVoidedErgebnis],
    collections: SpielSaveCollections,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Owe both clubs a declared loss this save brings, and both clubs of each result it deletes, in the save's transaction."""

    # Ahead of the read, so a save owing no mail reads no season row.
    if not voided and not brings_a_declared_loss(stored=stored, patched=judged.patched):
        return

    by_id = {spiel.id: spiel for spiel in judged.saison}
    told = [judged.patched, *(by_id[each.spiel_id] for each in voided)]
    clubs = {side.team_id for spiel in told for side in (spiel.team1, spiel.team2) if side is not None}
    junctions = await pull_whole_from_db(
        collection=collections.saison_teams_collection,
        db_filter={"saison_id": judged.saison_id, "team_id": {"$in": sorted(clubs, key=str)}},
        projection=["team_id", "name", "kontakte"],
        session=session,
    )
    named = {row["team_id"]: row for row in junctions}
    mails = [
        *award_notices_of(stored=stored, patched=judged.patched, junctions=named),
        *voided_notices_of(saison=judged.saison, voided=voided, caused_by_spiel_nr=judged.patched.spiel_nr, junctions=named),
    ]
    await enqueue_mails(outbox_collection=collections.outbox_collection, session=session, mails=mails, now=now)


async def owe_the_kostenanteil_in_session(
    *,
    # The fixture as the save read it, and as it stores it: neither the release nor the bracket's resolution rewrites its
    # ground or its referee.
    stored: FLSpiel,
    patched: FLSpiel,
    spiele_collection: ReadCollection,
    spielbestaetigungen_collection: ReadCollection,
    saison_teams_collection: ReadCollection,
    outbox_collection: AsyncCollection,
    now: datetime,
    session: AsyncClientSession,
) -> None:
    """Owe each club asked about the fixture as the save leaves it its share where the save changed it, keyed by the `version` left."""

    share = settled_share_of(patched.model_dump())
    if share is None or share == settled_share_of(stored.model_dump()):
        return

    # After the save's last write, as the resolution can re-field this fixture's own sides, and through the match read, which
    # joins the names the share's mail states.
    [raw] = await aggregate_many_from_db(
        collection=spiele_collection, pipeline=build_spiele_pipeline(db_filter={"_id": stored.id}), session=session
    )
    spiel = FLSpielJoinedAdmin.model_validate(raw)
    rows = await pull_whole_from_db(
        collection=spielbestaetigungen_collection,
        db_filter=build_held_filter(saison_id=spiel.saison_id, spiel_ids=[spiel.id]),
        projection=CLOSE_FIELDS,
        session=session,
    )
    sides: dict[Any, FLSpielSide] = {team_id: side for side in SIDES if (team_id := team_id_of(raw, side)) is not None}
    junctions = await pull_whole_from_db(
        collection=saison_teams_collection,
        db_filter={"saison_id": spiel.saison_id, "team_id": {"$in": list(sides)}},
        projection=["team_id", "kontakte", "austritt"],
        session=session,
    )
    asked = teams_asked_as_it_stands(rows=rows, spiel=raw, austritte=austritte_of(junctions), now=now)
    mails = [
        mail
        for junction in junctions
        if junction["team_id"] in asked
        for mail in club_mails(
            spiel=spiel,
            junction=junction,
            # Composed for each club, whose own name it states.
            data=kostenbeitrag_data_of(spiel=raw, side=sides[junction["team_id"]], today=clock.german_day(now)),
            # The same on the save's retry, and raised by the next save.
            occasion=f"spiel/{spiel.id}/kostenbeitrag/{spiel.version}",
        )
    ]
    await enqueue_mails(outbox_collection=outbox_collection, session=session, mails=mails, now=now)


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
    """Save one fixture in the caller's transaction and resolve its season's bracket, stamping `adopts_bericht`."""

    judged = await _judge_spiel_save(spiel_id=spiel_id, payload=payload, collections=collections, now=now, session=session)
    stored = stored_in_slice(spiel_id, judged.saison)

    # From the normalised fixture, with keys off the payload's field set: keys off the fixture would put `saison_id`,
    # `saison_phase`, `spiel_nr` and `spieltag_id` in the `$set`.
    written = {*SPIEL_PATCH_WRITTEN_FIELDS, "ergebnis"}
    document = judged.patched.model_dump(include=written)

    # The fixture's one count moves for a change alone: a save storing what stands, as an adoption of the result its
    # fields already hold, raises no version that would refuse every other open editor, and the Protokoll records no
    # change nobody made. Only where resolving the bracket would move nothing either, as the dry run resolves it: on a
    # stale bracket it names results the resolution voids, and a save skipping it would refuse their confirmation.
    held = stored.model_dump(include=written)
    unchanged = document == held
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
        if judged.outlasts_spieltag:
            await patch_one_in_db(
                collection=collections.spieltage_collection,
                db_filter={"_id": stored.spieltag_id},
                update={"$set": {"end": judged.patched.date}},
                expected_version=None,
                session=session,
                return_document=ReturnDocument.BEFORE,
            )
            # A season's end moved under this save conflicts with it, and the retry judges the day against the moved end.
            await anchor_in_db(collection=collections.saisons_collection, db_filter={"_id": judged.saison_id}, session=session)

        # A match to come holds no entry naming nobody, so a re-dating putting a played match back among those to come
        # drops them from its line-ups.
        if is_played(date=stored.date, time=stored.time, now=now) and not is_played(
            date=judged.patched.date, time=judged.patched.time, now=now
        ):
            await drop_nameless_entries(aufstellungen_collection=collections.aufstellungen_collection, spiel_id=spiel_id, session=session)

        # Split on the stored result, so the Protokoll tells a result from a re-dating without holding either value.
        ergebnis_moved = any(document[field] != held[field] for field in ("ergebnis", "elfmeterschiessen"))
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
        spiele_collection=collections.spiele_collection, saison=judged.saison, releases=judged.releases, session=session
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

    await _owe_the_result_notices(judged=judged, stored=stored, voided=voided_ergebnisse, collections=collections, now=now, session=session)

    # A write to the referee's row, since their erasure, retirement or a rival booking writes none of this save's fixtures;
    # a venue takes none, a fault landing beside the save being one the Übersicht names.
    for schiedsrichter_id in (judged.anchored_schiedsrichter, *booked_again_by_the_release, *booked_again_by_the_resolution):
        if schiedsrichter_id is not None:
            await anchor_a_booked_schiedsrichter(
                schiedsrichter_collection=collections.schiedsrichter_collection, schiedsrichter_id=schiedsrichter_id, session=session
            )

    # Each fixture the save wrote, its own, each side released and each the resolution re-fielded, as it leaves them: no
    # close tells a party told and not asked since of a change, so the save tells it what the close would.
    touched = {spiel_id, *(release.spiel_id for release in released_sides), *(advancement.spiel_id for advancement in advanced_to)}
    by_id = {spiel.id: spiel for spiel in judged.saison}
    changed = await pull_told_spiele(
        spiele_collection=collections.spiele_collection, db_filter={"_id": {"$in": list(touched)}}, session=session
    )
    await owe_the_told_notices_in_session(
        changes=changes_keyed_by_version(
            stored={each: by_id[each].model_dump() for each in touched},
            changed=changed,
            austritte=departures_of(judged.membership),
        ),
        saison_id=judged.saison_id,
        spielbestaetigungen_collection=collections.spielbestaetigungen_collection,
        saison_teams_collection=collections.saison_teams_collection,
        schiedsrichter_collection=collections.schiedsrichter_collection,
        outbox_collection=collections.outbox_collection,
        now=now,
        session=session,
    )
    await owe_the_kostenanteil_in_session(
        stored=stored,
        patched=judged.patched,
        spiele_collection=collections.spiele_collection,
        spielbestaetigungen_collection=collections.spielbestaetigungen_collection,
        saison_teams_collection=collections.saison_teams_collection,
        outbox_collection=collections.outbox_collection,
        now=now,
        session=session,
    )

    # After the resolution, which can re-field this fixture's sides and raise its version again.
    saved = await pull_one_from_db(
        collection=collections.spiele_collection,
        db_filter={"_id": spiel_id},
        projection={"team1.team_id": 1, "team2.team_id": 1, VERSION_FIELD: 1},
        session=session,
    )

    # Here and with the session, never after the commit or off it: a save refused or rolled back stamps nothing, and a
    # miss refuses nothing where the fixture moved.
    if adopts_bericht is not None:
        await stamp_the_decision(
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
    )
