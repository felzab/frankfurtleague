from collections.abc import Mapping
from datetime import datetime
from typing import Any, Final

from fastapi import APIRouter

from app.api.aufstellungen.services import compose_public_aufstellungen, public_aufstellungen_lookup
from app.api.saisons.crud import CURRENT_SAISON_FILTER, pull_finale_by_saison, pull_landing_windows
from app.api.saisons.schemas import (
    SAISON_FRAME_FIELDS,
    SAISON_FRAME_ORDER,
    FLBewerbungWindow,
    FLLandingBeforeStart,
    FLLandingCounts,
    FLLandingDecided,
    FLLandingOpeningSpiel,
    FLLandingResponse,
    FLLandingRunning,
    FLSaisonFrameResponse,
    FLSaisonRecord,
    FLSaisonRules,
    FLSaisonStagesResponse,
    FLSpielPageResponse,
    FLSpielSideStanding,
    FLSpielSideStandings,
    FLTeamPageResponse,
    saison_start,
)
from app.api.saisons.services import (
    SPIELTAG_POSITION_LOOKUP,
    SPIELTAG_ROWS_AS,
    base_tier_status_term,
    compose_stages,
    has_started,
    public_podium,
    spieltag_of,
)
from app.api.saisons.torschuetzen import FLTorschuetzenResponse, build_torschuetzen_pipeline, count_tore, rank_torschuetzen
from app.api.saisons.visibility import PublicSaison, resolve_public_saison
from app.api.spielberichte.services import build_public_bericht_pipeline, build_state_pipeline, compose_public_bericht
from app.api.spiele.schemas import FLSpielJoined, FLSpielJoinedListAdapter, team_id_of, unplayed_filter
from app.api.spiele.services import build_named_spiele_pipeline, build_spiele_pipeline
from app.api.spieler.schemas import FLSpielerListAdapter
from app.api.spieler.services import build_spieler_pipeline
from app.api.spieltage.schemas import FLKoRundeResponse, FLSpielplanResponse, FLSpielplanSpieltag, FLSpieltag
from app.api.spieltage.services import build_spielplan, next_spieltag_id
from app.api.teams.crud import pull_tabelle
from app.api.teams.schemas import (
    FLSaisonTeamEntry,
    FLSaisonTeamEntryListAdapter,
    FLSaisonTeamsResponse,
    FLTabelleResponse,
    FLTeamPageTeam,
)
from app.api.teams.services import build_team_pipeline, counting_spiele_match
from app.core import clock
from app.core.collections import Collection
from app.core.concurrency import concurrently
from app.core.crud import GERMAN_COLLATION, aggregate_many_from_db, pull_many_from_db, pull_one_from_db, pull_whole_from_db
from app.core.dependencies import (
    GermanDay,
    GermanyNow,
    PicturesReadCollection,
    SaisonSpielerReadCollection,
    SaisonsReadCollection,
    SaisonTeamsReadCollection,
    SpielberichteReadCollection,
    SpieleReadCollection,
    SpieltageReadCollection,
    TeamsReadCollection,
)
from app.core.exceptions import DocumentNotFoundError
from app.core.readonly import ReadCollection
from app.core.routing import by_id
from app.core.security import BASE_TIER
from app.shared.schemas.bounds import LIST_LIMIT_DEFAULT
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.literals import SIDES

router = APIRouter(
    prefix="/saisons",
    dependencies=BASE_TIER,
)


@router.get("/frame", summary="The season pages' frame")
async def get_frame(saisons_collection: SaisonsReadCollection) -> FLSaisonFrameResponse:
    """Every season, a planned one included, the newest first, and the one the site is on, null for a league that has none."""

    saisons_raw = await pull_many_from_db(
        collection=saisons_collection,
        db_filter={},
        sort_by=list(SAISON_FRAME_ORDER.items()),
        projection=["_id", *SAISON_FRAME_FIELDS],
        limit=LIST_LIMIT_DEFAULT,
    )

    # The stored status alone: `uniq_saison_active` holds at most one, and activating the next
    # season is the one write that moves it, so a finished season stays the site's until then.
    active_saison_id = next((str(raw["_id"]) for raw in saisons_raw if raw["status"] == "active"), None)

    return FLSaisonFrameResponse.model_validate({"saisons": saisons_raw, "active_saison_id": active_saison_id})


# How many matches the landing's card shows while the season runs: one of each side where both hold one, else this many
# of the side that does. Each side reads this many, so a side alone can fill the card.
LANDING_SPIELE: Final = 2


def _opening_spiel_pipeline(saison_id: str) -> list[Mapping[str, Any]]:
    """The season's earliest dated group match, a timed one ahead of an untimed one on the same day, with its matchday's `position`."""

    return [
        {"$match": {"saison_id": saison_id, "saison_phase": "gruppenphase", "date": {"$type": "string"}}},
        # A null sorts ahead of every time, so an untimed fixture would otherwise hide the opening day's Anpfiff.
        {"$set": {"untimed": {"$ne": [{"$type": "$time"}, "string"]}}},
        {"$sort": {"date": 1, "untimed": 1, "time": 1, "spiel_nr": 1}},
        # Ahead of the lookups, so they join the one match served rather than every dated one.
        {"$limit": 1},
        SPIELTAG_POSITION_LOOKUP,
        # The stored fixture names no side: each is named as every fixture read names it, its one match already chosen.
        *build_named_spiele_pipeline(
            {},
            projection={
                "_id": 0,
                "date": 1,
                "time": 1,
                "spieltag_position": {"$first": f"${SPIELTAG_ROWS_AS}.position"},
                "team1": 1,
                "team2": 1,
                "sonderereignis": 1,
            },
        ),
    ]


async def _opening_spiel(*, spiele_collection: ReadCollection, saison_id: str) -> FLLandingOpeningSpiel | None:
    """The season's opening match, the one match its landing and its stages both name, null while no group match is dated."""

    rows = await aggregate_many_from_db(collection=spiele_collection, pipeline=_opening_spiel_pipeline(saison_id), limit=1)

    return FLLandingOpeningSpiel.model_validate(rows[0]) if rows else None


async def _no_rows() -> list[Mapping[str, Any]]:
    """What a read the landing's state cannot serve answers, without the round trip."""

    return []


def _listed_team(past_ids: list[Any]) -> tuple[Mapping[str, Any], ...]:
    """A club a season's Teams page lists: one that has not left the league, or one whose row is in a season now `past`."""

    return (
        {
            "$lookup": {
                "from": Collection.TEAMS,
                "localField": "team_id",
                "foreignField": "_id",
                "pipeline": [{"$project": {"_id": 0, "inactive_since": 1}}],
                "as": "team",
            }
        },
        # `$elemMatch` rather than a `team.0.inactive_since` path, which a missing field "0" in the joined element matches as null.
        {"$match": {"$or": [{"team": {"$elemMatch": {"inactive_since": None}}}, {"saison_id": {"$in": past_ids}}]}},
    )


async def _league_counts(
    *, saisons_collection: ReadCollection, spiele_collection: ReadCollection, saison_teams_collection: ReadCollection
) -> FLLandingCounts:
    """The league's figures over every season but a planned one."""

    # Whole, since a season past the page would drop its clubs and matches from the figures in silence.
    public = await pull_whole_from_db(collection=saisons_collection, db_filter=base_tier_status_term(), projection=["status"])
    in_a_public_saison = {"saison_id": {"$in": [row["_id"] for row in public]}}
    counted_raw, schulen_raw = await concurrently(
        # The matches the Tabelle counts, every phase's: one group, so the goals and the matches stand on one basis.
        aggregate_many_from_db(
            collection=spiele_collection,
            pipeline=[
                {"$match": {**counting_spiele_match(), **in_a_public_saison}},
                {"$group": {"_id": None, "tore": {"$sum": {"$add": ["$team1.tore", "$team2.tore"]}}, "spiele": {"$sum": 1}}},
            ],
        ),
        # The clubs the seasons' Teams pages list, a club playing several seasons one school.
        aggregate_many_from_db(
            collection=saison_teams_collection,
            pipeline=[
                {"$match": in_a_public_saison},
                *_listed_team([row["_id"] for row in public if row["status"] == "past"]),
                {"$group": {"_id": "$team_id"}},
                {"$count": "schulen"},
            ],
        ),
    )

    return FLLandingCounts(
        count_saisons=len(public),
        count_schulen=schulen_raw[0]["schulen"] if schulen_raw else 0,
        # No group row where no match counts yet.
        count_spiele=counted_raw[0]["spiele"] if counted_raw else 0,
        count_tore=counted_raw[0]["tore"] if counted_raw else 0,
    )


async def _landing_saison(
    *,
    saisons_collection: ReadCollection,
    spiele_collection: ReadCollection,
    teams_collection: ReadCollection,
    now: datetime,
) -> FLLandingBeforeStart | FLLandingRunning | FLLandingDecided | None:
    """The season the site is on in its state, null for a league that has none."""

    # The `active` season, which no tier withholds.
    saison_raw = await saisons_collection.find_one(CURRENT_SAISON_FILTER, projection=["_id", "start_date", "rules"])
    if saison_raw is None:
        return None

    saison_id = str(saison_raw["_id"])
    rules = FLSaisonRules.model_validate(saison_raw["rules"])
    in_saison = {"saison_id": saison_id}
    today = clock.german_day(now)
    # The start every start lock reads, known before any match is read so a season before it sends no read of its
    # results; the opening match is read in every state, since from the start its kick-off decides.
    started = has_started(start_date=saison_raw["start_date"], today=today)
    opening_spiel, recent_raw, upcoming_raw, finale_by_saison, teams = await concurrently(
        _opening_spiel(spiele_collection=spiele_collection, saison_id=saison_id),
        aggregate_many_from_db(
            collection=spiele_collection,
            pipeline=build_spiele_pipeline(
                db_filter={**in_saison, "ergebnis": {"$ne": None}},
                sort_by=[("date", -1), ("time", -1), ("spiel_nr", -1)],
                limit=LANDING_SPIELE,
            ),
        )
        if started
        else _no_rows(),
        aggregate_many_from_db(
            collection=spiele_collection,
            pipeline=build_spiele_pipeline(
                db_filter={**in_saison, "date": {"$gte": today}, **unplayed_filter()},
                sort_by=[("date", 1), ("time", 1), ("spiel_nr", 1)],
                limit=LANDING_SPIELE,
            ),
        )
        if started
        else _no_rows(),
        pull_finale_by_saison(spiele_collection=spiele_collection, saison_ids=[saison_id]),
        _teams_of(teams_collection=teams_collection, saison_id=saison_id),
    )

    start = saison_start(saison_raw["start_date"])
    points, forfeit_ergebnis = rules.points, rules.forfeit_ergebnis

    # Decided by the one rule every read of a season's podium uses, so no two say different words of one season.
    podium = public_podium(finale_by_saison.get(saison_id, []))
    if podium is not None:
        return FLLandingDecided(
            id=saison_id, state="decided", starts_at=start, podium=podium, teams=teams, points=points, forfeit_ergebnis=forfeit_ergebnis
        )
    # Running from the instant the countdown counts to, so the countdown never leaves the card with time left: the opening
    # match's kick-off where it holds one, else the start.
    anpfiff_at = None if opening_spiel is None else opening_spiel.anpfiff_at
    if started and (anpfiff_at is None or anpfiff_at <= now):
        if recent_raw and upcoming_raw:
            recent_raw, upcoming_raw = recent_raw[:1], upcoming_raw[:1]
        return FLLandingRunning(
            id=saison_id,
            state="running",
            starts_at=start,
            recent=FLSpielJoinedListAdapter.validate_python(recent_raw),
            upcoming=FLSpielJoinedListAdapter.validate_python(upcoming_raw),
            teams=teams,
            points=points,
            forfeit_ergebnis=forfeit_ergebnis,
        )

    return FLLandingBeforeStart(
        id=saison_id,
        state="before_start",
        starts_at=start,
        opening_spiel=opening_spiel,
        teams=teams,
        points=points,
        forfeit_ergebnis=forfeit_ergebnis,
    )


def _window_of(saison_raw: Mapping[str, Any]) -> FLBewerbungWindow:
    registrierung = saison_raw.get("registrierung")

    return FLBewerbungWindow(
        saison_id=str(saison_raw["_id"]),
        end=saison_raw["bewerbung"]["end"],
        starts_at=saison_start(saison_raw["start_date"]),
        registrierung_ends_on=None if registrierung is None else registrierung["end"],
    )


@router.get("/landing", summary="The landing")
async def get_landing(
    saisons_collection: SaisonsReadCollection,
    spiele_collection: SpieleReadCollection,
    saison_teams_collection: SaisonTeamsReadCollection,
    teams_collection: TeamsReadCollection,
    germany_now: GermanyNow,
) -> FLLandingResponse:
    """The season the site is on, `before_start`, `running` or `decided`, null for a league that has none.

    Beside it, the application windows and the league's figures over every season but a planned one, counted on every read.
    """

    # The windows and the figures beside the season's two steps rather than after them, so they add no step to the read.
    saison, windows, counts = await concurrently(
        _landing_saison(
            saisons_collection=saisons_collection,
            spiele_collection=spiele_collection,
            teams_collection=teams_collection,
            now=germany_now,
        ),
        pull_landing_windows(saisons_collection=saisons_collection, today=clock.german_day(germany_now)),
        _league_counts(
            saisons_collection=saisons_collection, spiele_collection=spiele_collection, saison_teams_collection=saison_teams_collection
        ),
    )

    return FLLandingResponse(
        saison=saison,
        bewerbung_window=None if windows.open is None else _window_of(windows.open),
        bewerbung_opens_on=windows.opens_on,
        counts=counts,
    )


@router.get("/{saison_id}/stages", summary="One Saison's stages")
async def get_stages(
    saison_id: str,
    saisons_collection: SaisonsReadCollection,
    spieltage_collection: SpieltageReadCollection,
    spiele_collection: SpieleReadCollection,
    today: GermanDay,
) -> FLSaisonStagesResponse:
    """One season as its stages, the one it stands at today and, once decided, its podium.

    A planned season is served with nothing of its draw; 404 for an unknown one.
    """

    in_saison = {"saison_id": saison_id}
    saison_raw, spieltage_raw, unplayed_raw, opening_spiel, finale_by_saison = await concurrently(
        # By its id alone: `compose_stages` withholds a planned season's draw, its opening match included.
        pull_one_from_db(collection=saisons_collection, db_filter={"_id": saison_id}),
        pull_whole_from_db(collection=spieltage_collection, db_filter=in_saison),
        pull_whole_from_db(collection=spiele_collection, db_filter={**in_saison, **unplayed_filter()}, projection=["spieltag_id", "date"]),
        _opening_spiel(spiele_collection=spiele_collection, saison_id=saison_id),
        pull_finale_by_saison(spiele_collection=spiele_collection, saison_ids=[saison_id]),
    )

    return compose_stages(
        saison=FLSaisonRecord.model_validate(saison_raw),
        spieltage=[FLSpieltag.model_validate(raw) for raw in spieltage_raw],
        unplayed=[(raw["spieltag_id"], raw["date"]) for raw in unplayed_raw],
        opening_spiel=opening_spiel,
        podium=public_podium(finale_by_saison.get(saison_id, [])),
        today=today,
    )


# The knockout phases, which the K.-o.-Runde shows of the same matchdays and matches the Spielplan does.
_KNOCKOUT_TERM: Mapping[str, Any] = {"saison_phase": {"$ne": "gruppenphase"}}


async def _spielplan_of(
    *,
    saison_id: str,
    saisons_collection: ReadCollection,
    spieltage_collection: ReadCollection,
    spiele_collection: ReadCollection,
    phase_term: Mapping[str, Any],
) -> tuple[PublicSaison, list[FLSpielplanSpieltag]]:
    """The season and its matchdays holding their matches, read beside the resolve, and served only once it passes."""

    db_filter = {"saison_id": saison_id, **phase_term}
    saison, spieltage_raw, spiele_raw = await concurrently(
        resolve_public_saison(saisons_collection=saisons_collection, saison_id=saison_id),
        pull_whole_from_db(collection=spieltage_collection, db_filter=db_filter),
        aggregate_many_from_db(collection=spiele_collection, pipeline=build_spiele_pipeline(db_filter=db_filter)),
    )

    return saison, build_spielplan(spieltage_raw, spiele_raw)


@router.get("/{saison_id}/spielplan", summary="One Saison's Spielplan")
async def get_spielplan(
    saison_id: str,
    saisons_collection: SaisonsReadCollection,
    spieltage_collection: SpieltageReadCollection,
    spiele_collection: SpieleReadCollection,
    today: GermanDay,
) -> FLSpielplanResponse:
    """Every matchday of one season with its matches, in playing order, and the matchday to open on.

    404 for a season this tier may not read.
    """

    saison, spieltage = await _spielplan_of(
        saison_id=saison_id,
        saisons_collection=saisons_collection,
        spieltage_collection=spieltage_collection,
        spiele_collection=spiele_collection,
        phase_term={},
    )

    return FLSpielplanResponse(spieltage=spieltage, current_spieltag_id=next_spieltag_id(spieltage, saison_status=saison.status, today=today))


@router.get("/{saison_id}/ko_runde", summary="One Saison's K.-o.-Runde")
async def get_ko_runde(
    saison_id: str,
    saisons_collection: SaisonsReadCollection,
    spieltage_collection: SpieltageReadCollection,
    spiele_collection: SpieleReadCollection,
) -> FLKoRundeResponse:
    """Every knockout matchday of one season with its matches in playing order, a side not yet known null beside its `quelle`.

    Empty before the draw; 404 for a season this tier may not read.
    """

    _, spieltage = await _spielplan_of(
        saison_id=saison_id,
        saisons_collection=saisons_collection,
        spieltage_collection=spieltage_collection,
        spiele_collection=spiele_collection,
        phase_term=_KNOCKOUT_TERM,
    )

    return FLKoRundeResponse(spieltage=spieltage)


@router.get("/{saison_id}/tabelle", summary="One Saison's Tabelle")
async def get_tabelle(
    saison_id: str,
    saisons_collection: SaisonsReadCollection,
    teams_collection: TeamsReadCollection,
    spiele_collection: SpieleReadCollection,
) -> FLTabelleResponse:
    """Each group's standing over the group phase with its goals counted on every read, how many of each group advance, and how it is scored.

    A club that left the season keeps its row; it holds no `platz` where it left before its group was decided, and
    neither does a club that has played no match, listed after every club that has; 404 for a season this tier may not
    read.
    """

    saison = await resolve_public_saison(saisons_collection=saisons_collection, saison_id=saison_id)
    tabelle = await pull_tabelle(
        teams_collection=teams_collection, spiele_collection=spiele_collection, saison_id=saison.id, rules=saison.rules
    )

    rules = saison.rules
    return FLTabelleResponse(
        gruppen=tabelle,
        qualifiers_per_gruppe=rules.qualifiers_per_gruppe,
        points=rules.points,
        tiebreak_order=rules.tiebreak_order,
    )


@router.get("/{saison_id}/torschuetzen", summary="One Saison's Torschützen")
async def get_torschuetzen(
    saison_id: str,
    saisons_collection: SaisonsReadCollection,
    spielberichte_collection: SpielberichteReadCollection,
    saison_spieler_collection: SaisonSpielerReadCollection,
) -> FLTorschuetzenResponse:
    """Every scorer of one season by goals, counted on every read, a name withheld where the pupil's consent withholds it.

    404 for a season this tier may not read.
    """

    _, berichte = await concurrently(
        resolve_public_saison(saisons_collection=saisons_collection, saison_id=saison_id),
        aggregate_many_from_db(collection=spielberichte_collection, pipeline=build_state_pipeline(saison_id=saison_id)),
    )
    tore = count_tore(berichte)
    kader_rows = await aggregate_many_from_db(
        collection=saison_spieler_collection,
        pipeline=build_torschuetzen_pipeline(saison_id=saison_id, spieler_ids=list(tore)),
        collation=GERMAN_COLLATION,
    )

    return FLTorschuetzenResponse(torschuetzen=rank_torschuetzen(tore, kader_rows))


async def _teams_of(*, teams_collection: ReadCollection, saison_id: str) -> list[FLSaisonTeamEntry]:
    """A season's clubs, a club that left the league listed in a `past` season alone."""

    teams_raw = await aggregate_many_from_db(
        collection=teams_collection,
        pipeline=build_team_pipeline(saison_id=saison_id),
        collation=GERMAN_COLLATION,
    )

    return FLSaisonTeamEntryListAdapter.validate_python(
        [{**raw, "austritt_type": (raw.get("austritt") or {}).get("type")} for raw in teams_raw]
    )


@router.get("/{saison_id}/teams", summary="One Saison's teams")
async def get_teams(saison_id: str, saisons_collection: SaisonsReadCollection, teams_collection: TeamsReadCollection) -> FLSaisonTeamsResponse:
    """The clubs of one season by name, each under the name and shorthand it plays that season under.

    404 for a season this tier may not read.
    """

    _, teams = await concurrently(
        resolve_public_saison(saisons_collection=saisons_collection, saison_id=saison_id),
        _teams_of(teams_collection=teams_collection, saison_id=saison_id),
    )

    return FLSaisonTeamsResponse(teams=teams)


@router.get(f"/{{saison_id}}/teams{by_id('team_id')}", summary="One team's page in one Saison")
async def get_team(
    saison_id: str,
    team_id: CustomObjectId,
    saisons_collection: SaisonsReadCollection,
    teams_collection: TeamsReadCollection,
    spiele_collection: SpieleReadCollection,
    saison_spieler_collection: SaisonSpielerReadCollection,
) -> FLTeamPageResponse:
    """One club in one season: the club, its row of the Tabelle, its matches and its squad.

    404 for a season this tier may not read and for a club the season does not hold.
    """

    # Beside the resolve: each needs the path's id alone, and none is served before the resolve has passed.
    saison, team_raw, spiele_raw, kader_raw = await concurrently(
        resolve_public_saison(saisons_collection=saisons_collection, saison_id=saison_id),
        # A club that left the league stays addressable by id: a caller holding one was given it by something.
        aggregate_many_from_db(
            collection=teams_collection, pipeline=build_team_pipeline(saison_id=saison_id, team_id=team_id, include_inactive=True)
        ),
        aggregate_many_from_db(
            collection=spiele_collection,
            pipeline=[
                *build_spiele_pipeline(
                    db_filter={"saison_id": saison_id, "$or": [{"team1.team_id": team_id}, {"team2.team_id": team_id}]},
                    sort_by=[("spiel_nr", 1)],
                ),
                SPIELTAG_POSITION_LOOKUP,
            ],
        ),
        aggregate_many_from_db(
            collection=saison_spieler_collection,
            pipeline=build_spieler_pipeline(team_id=team_id, saison_id=saison_id),
            collation=GERMAN_COLLATION,
        ),
    )

    if not team_raw:
        raise DocumentNotFoundError()

    # After the resolve, being the one read that needs the season's rules.
    tabelle = await pull_tabelle(
        teams_collection=teams_collection, spiele_collection=spiele_collection, saison_id=saison.id, rules=saison.rules
    )

    standing = next((row for rows in tabelle.values() for row in rows if row.id == team_id), None)

    return FLTeamPageResponse.model_validate(
        {
            "team": FLTeamPageTeam.model_validate(team_raw[0]),
            "standing": standing,
            "spiele": [{**spiel_raw, **spieltag_of(spiel_raw)} for spiel_raw in spiele_raw],
            "kader": FLSpielerListAdapter.validate_python(kader_raw),
        }
    )


@router.get(f"/{{saison_id}}/spiele{by_id('spiel_id')}", summary="One Spiel's page")
async def get_spiel(
    saison_id: str,
    spiel_id: CustomObjectId,
    saisons_collection: SaisonsReadCollection,
    spiele_collection: SpieleReadCollection,
    teams_collection: TeamsReadCollection,
    spielberichte_collection: SpielberichteReadCollection,
    pictures_collection: PicturesReadCollection,
    germany_now: GermanyNow,
) -> FLSpielPageResponse:
    """One match as its page and its pop-up show it, each side of a group match with its group and `platz`; 404 outside a readable season.

    Each side's line-up from one hour before kick-off, the scorers and cards only while the report is adopted and
    unchanged since, every pupil through the public mask.
    """

    saison, spiele_raw, berichte_raw, pictures_raw = await concurrently(
        resolve_public_saison(saisons_collection=saisons_collection, saison_id=saison_id),
        aggregate_many_from_db(
            collection=spiele_collection,
            pipeline=[
                *build_spiele_pipeline(db_filter={"_id": spiel_id, "saison_id": saison_id}),
                SPIELTAG_POSITION_LOOKUP,
                public_aufstellungen_lookup(),
            ],
            limit=1,
        ),
        aggregate_many_from_db(collection=spielberichte_collection, pipeline=build_public_bericht_pipeline(spiel_id), limit=1),
        pull_whole_from_db(collection=pictures_collection, db_filter={"owner_id": spiel_id}, projection=["_id"]),
    )
    if not spiele_raw:
        raise DocumentNotFoundError()

    spiel_raw = spiele_raw[0]
    standings = FLSpielSideStandings(team1=None, team2=None)

    if spiel_raw["saison_phase"] == "gruppenphase":
        tabelle = await pull_tabelle(
            teams_collection=teams_collection, spiele_collection=spiele_collection, saison_id=saison.id, rules=saison.rules
        )
        placed: dict[Any, FLSpielSideStanding] = {
            row.id: FLSpielSideStanding(gruppe=gruppe, platz=row.platz) for gruppe, rows in tabelle.items() for row in rows
        }
        standings = FLSpielSideStandings(**{side: placed.get(team_id_of(spiel_raw, side)) for side in SIDES})

    spieltag = spieltag_of(spiel_raw)

    return FLSpielPageResponse(
        spiel=FLSpielJoined.model_validate(spiel_raw),
        spieltag_position=spieltag["spieltag_position"],
        count_spieltage_in_phase=spieltag["count_spieltage_in_phase"],
        standings=standings,
        aufstellungen=compose_public_aufstellungen(spiel_raw, now=germany_now),
        bericht=compose_public_bericht(berichte_raw[0], spiel_raw) if berichte_raw else None,
        # Sorted here, so the database sorts no picture's bytes.
        photo_ids=sorted(row["_id"] for row in pictures_raw),
    )
