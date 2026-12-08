"""A season's Torschützen: the goals of the reports that read `adopted`, counted on every read and stored nowhere."""

from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from bson import ObjectId
from pydantic import Field

from app.api.spielberichte.schemas import FLSpielberichtBericht
from app.api.spielberichte.services import bericht_state_of
from app.api.spieler.services import PUBLIC_PERSON
from app.core.collections import Collection
from app.shared.schemas.custom import CustomObjectId
from app.shared.schemas.literals import FLSpielerPosition
from app.shared.schemas.responses import BaseReadModel


class FLTorschuetze(BaseReadModel):
    """One pupil's goals of a season, under the club their squad row of it names.

    The surname is an initial. Both names, the number and the position are null where the pupil's consent withholds the
    name.
    """

    # No record id: it would tie together every row of a pupil whose name is withheld.

    # Shared by every pupil with as many goals, the next count's place falling behind them all.
    platz: int = Field(ge=1)
    first_name: str | None
    last_name: str | None
    nummer: str | None
    position: FLSpielerPosition | None
    team_id: CustomObjectId
    # Both as the club plays the season under.
    team_name: str
    team_shorthand: str
    tore: int = Field(ge=1)


class FLTorschuetzenResponse(BaseReadModel):
    """Every scorer of one season by goals, an own goal and a goal naming nobody counting for no one.

    Pupils level on goals share a `platz`, the named ahead of the nameless. A goal counts while its match's report reads
    adopted, as the match's page shows it.
    """

    torschuetzen: list[FLTorschuetze]


def count_tore(berichte: Iterable[Mapping[str, Any]]) -> Counter[ObjectId]:
    """Each pupil's goals over `build_state_pipeline`'s documents, by the state the match's page shows its scorers in."""

    tore: Counter[ObjectId] = Counter()
    for row in berichte:
        bericht = FLSpielberichtBericht.model_validate(row["bericht"])
        # Never the stored flag: a result corrected since the adoption leaves it standing.
        if bericht_state_of(bericht, row["spiel"]) == "adopted":
            tore.update(tor.spieler_id for tor in bericht.scorers if tor.spieler_id is not None and not tor.eigentor)

    return tore


def build_scorers_pipeline(*, saison_id: str, spieler_ids: Sequence[ObjectId]) -> list[Mapping[str, Any]]:
    """These pupils' squad rows of the season by the name served, a retired row among them, run on `saison_spieler`."""

    return [
        {"$match": {"spieler_id": {"$in": list(spieler_ids)}, "saison_id": saison_id}},
        {
            "$lookup": {
                "from": Collection.SPIELER,
                "localField": "spieler_id",
                "foreignField": "_id",
                # Masked at the join, so no consent record and no withheld name leaves the database.
                "pipeline": [{"$project": {"_id": 0, **PUBLIC_PERSON}}],
                "as": "person",
            }
        },
        {"$unwind": "$person"},
        {
            "$lookup": {
                "from": Collection.SAISON_TEAMS,
                "localField": "team_id",
                "foreignField": "team_id",
                "pipeline": [{"$match": {"saison_id": saison_id}}, {"$project": {"_id": 0, "name": 1, "shorthand": 1}}],
                "as": "team",
            }
        },
        {"$unwind": "$team"},
        {
            "$project": {
                "_id": 0,
                "spieler_id": 1,
                "first_name": "$person.first_name",
                "last_name": "$person.last_name",
                "nummer": 1,
                "position": 1,
                "team_id": 1,
                "team_name": "$team.name",
                "team_shorthand": "$team.shorthand",
            }
        },
        {"$sort": {"first_name": 1, "last_name": 1, "team_name": 1}},
    ]


def rank_torschuetzen(tore: Mapping[ObjectId, int], kader_rows: Iterable[Mapping[str, Any]]) -> list[FLTorschuetze]:
    """`build_scorers_pipeline`'s rows ranked by their goals, their order kept among the named and among the nameless of one place."""

    ranked = sorted(kader_rows, key=lambda row: (-tore[row["spieler_id"]], row["first_name"] is None))
    counts = [tore[row["spieler_id"]] for row in ranked]

    return [
        FLTorschuetze.model_validate(
            {
                **row,
                # Beside a withheld name either would say who the pupil is.
                **({"nummer": None, "position": None} if row["first_name"] is None else {}),
                "platz": counts.index(count) + 1,
                "tore": count,
            }
        )
        for row, count in zip(ranked, counts, strict=True)
    ]
