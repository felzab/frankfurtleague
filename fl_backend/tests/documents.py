"""The stored shapes both tiers build from, plain functions, since the runner a case enters and a module's corpus take no fixture."""

import copy
from collections.abc import Iterable, Mapping, Sequence
from datetime import UTC, datetime
from typing import Any, Final, TypeAliasType, get_args
from zoneinfo import ZoneInfo

from bson import ObjectId

from app.api.address_change.services import compose_record
from app.api.bewerbungen.services import compose_confirmations, compose_einwilligung
from app.api.invitations.services import compose_invitation
from app.api.outbox.schemas import FLBanData, FLOutboxData, FLOutboxReference
from app.api.outbox.services import OwedMail, row_of
from app.api.registrierungen.services import compose_confirmation, compose_confirmation_update, compose_registrierung
from app.api.schiedsrichter.services import compose_mint_update
from app.api.spielbestaetigungen.services import compose_ansetzung
from app.api.teams.services import compose_kontakt_confirmation
from app.core.clock import utc_stamp
from app.core.collections import Collection
from app.core.crud import ANCHOR_FIELD
from app.readback import RECORD_MODELS
from app.shared.einwilligung_evidence import EVIDENCE, compose_initial
from app.shared.folding import league_address
from app.shared.links import confirmation_deadline_from
from app.shared.mailbox import mailbox_anchor_ids
from app.shared.schemas.einwilligung import (
    FLPersonChoices,
    FLSchiedsrichterChoices,
    FLSchiedsrichterTextVersion,
    FLSeatChoices,
    FLSeatTextVersion,
    FLSpielerTextVersion,
)
from app.shared.schemas.literals import KONTAKT_SEATS
from app.shared.tokens import hash_token

# A value default here is one no test reads, so a case asserting on a value passes it at the call; a null, `False` or
# `gruppenphase` default is the ordinary state a seed stands in, and a case wanting another passes it.
ADDRESS: Final[Mapping[str, str]] = {
    "street": "Hanauer Landstraße",
    "house_number": "12a",
    "postcode": "60314",
    "district": "Ostend",
    "city": "Frankfurt am Main",
}

# A club's exit from a season, as its `saison_teams` row stores it. A dict rather than a model: Pydantic could not
# express a row its record model rejects.
AUSTRITT: Final[Mapping[str, Any]] = {"type": "disqualifikation", "reason": "Nicht angetreten zum Spieltag", "date": "2026-03-14"}

_GERMANY: Final = ZoneInfo("Europe/Berlin")


def read_back_document(collection: Collection, document: dict[str, Any]) -> dict[str, Any]:
    """`document`, once its record model has read it as the read-back does, so a seed breaking one on purpose lays the break over this."""

    # `forbid`, since the models ignore an unknown key at runtime: a seed writing a field its model dropped would pass.
    # The id is the one the insert mints where the builder leaves it out.
    RECORD_MODELS[collection].model_validate({"_id": ObjectId(), **document}, extra="forbid")
    return document


def label_of(alias: TypeAliasType) -> str:
    """The one label a consent's `Literal` admits, read off the alias so no suite spells it twice."""

    return get_args(alias.__value__)[0]


# The label each kind of record's press names.
SEAT_TEXT_VERSION: Final = label_of(FLSeatTextVersion)
SPIELER_TEXT_VERSION: Final = label_of(FLSpielerTextVersion)
SCHIEDSRICHTER_TEXT_VERSION: Final = label_of(FLSchiedsrichterTextVersion)


def person_choices(**given: bool) -> dict[Any, bool]:
    """A pupil's four answers, no but where `given` says otherwise."""

    return {**dict.fromkeys(FLPersonChoices.model_fields, False), **given}


def schiedsrichter_choices(**given: bool) -> dict[Any, bool]:
    """A referee's five answers, no but where `given` says otherwise."""

    return {**dict.fromkeys(FLSchiedsrichterChoices.model_fields, False), **given}


def person_press(text_version: str, *, shown: Iterable[str] = ("website_name",), **moved: bool) -> dict[str, Any]:
    """A press on a pupil's or a referee's record as the page sends one, drawn over `shown` and what the press takes back."""

    asked = FLSchiedsrichterChoices if text_version == SCHIEDSRICHTER_TEXT_VERSION else FLPersonChoices

    return {**dict.fromkeys(asked.model_fields), **moved, "shown": _shown(shown, moved), "text_version": text_version}


def seat_press(*, shown: Iterable[str] = (), **moved: bool) -> dict[str, Any]:
    """A press on a person's seats as the page sends one, drawn over `shown` and what the press takes back."""

    return {**dict.fromkeys(FLSeatChoices.model_fields), **moved, "shown": _shown(shown, moved), "text_version": SEAT_TEXT_VERSION}


def _shown(shown: Iterable[str], moved: Mapping[str, bool]) -> list[str]:
    return sorted({*shown, *(choice for choice, value in moved.items() if not value)})


def confirmed_instant(tag: str) -> str:
    """The instant a seed's person confirmed on `tag`: noon in Germany, spelled as `utc_stamp` spells evidence."""

    return utc_stamp(datetime.fromisoformat(f"{tag}T12:00:00").replace(tzinfo=_GERMANY))


# A pupil's record as their own confirmation wrote it and their admission carried it onto the person,
# giving the name on the website alone.
EINWILLIGUNG: Final[Mapping[str, Any]] = compose_initial(
    confirmed_at="2026-01-20",
    chosen=person_choices(website_name=True),
    at=confirmed_instant("2026-01-20"),
    text_version=SPIELER_TEXT_VERSION,
)


def unentschieden_points(*, win: int = 3, draw: int = 1, loss: int = 0) -> dict[str, Any]:
    """A season's `points` where a level group match stands as a draw."""

    return {"kind": "unentschieden", "win_points": win, "draw_points": draw, "loss_points": loss}


def elfmeterschiessen_points(*, win: int = 3, elfmeterschiessen_win: int = 2, elfmeterschiessen_loss: int = 1, loss: int = 0) -> dict[str, Any]:
    """A season's `points` where a level group match goes to a shoot-out."""

    return {
        "kind": "elfmeterschiessen",
        "win_points": win,
        "elfmeterschiessen_win_points": elfmeterschiessen_win,
        "elfmeterschiessen_loss_points": elfmeterschiessen_loss,
        "loss_points": loss,
    }


# The ordinary competition, so no rule a suite is not about refuses first. Every key spelled out, so a
# key added to `FLSaisonRules` fails a seed rather than taking a default nobody picked.
_RULES: Final[Mapping[str, Any]] = {
    "points": unentschieden_points(),
    "qualifiers_per_gruppe": 2,
    "number_of_gruppen": 4,
    "teams_per_gruppe": 4,
    "tiebreak_order": "tordifferenz",
    "max_kader_size": 18,
    "forfeit_ergebnis": {"sieger_tore": 3, "verlierer_tore": 0},
    "allowed_stufen": ["E1", "Q1", "Q2", "Q3", "Q4"],
}


def rules_document(**overrides: Any) -> dict[str, Any]:
    """A season's `rules` block; `deepcopy`, since two seasons in one test would otherwise share its lists."""

    return {**copy.deepcopy(dict(_RULES)), **overrides}


def saison_document(saison_id: str, status: str, **fields: Any) -> dict[str, Any]:
    """The first half of the id's year, which covers the matchdays the default rules imply."""

    return read_back_document(
        Collection.SAISONS,
        {
            "_id": saison_id,
            "start_date": f"{saison_id}-01-01",
            "end_date": f"{saison_id}-06-30",
            "status": status,
            "rules": rules_document(),
            "bewerbung": None,
            "registrierung": None,
            "version": 0,
            **fields,
        },
    )


def school_year_saison_document(saison_id: str, status: str) -> dict[str, Any]:
    """A season named by its school year, `"2526"` running from August 2025 to June 2026, open to the two upper years."""

    return saison_document(
        saison_id,
        status,
        start_date=f"20{saison_id[:2]}-08-01",
        end_date=f"20{saison_id[2:]}-06-30",
        rules=rules_document(allowed_stufen=["Q1", "Q2"]),
    )


def team_document(team_id: Any, name: str, shorthand: str, **fields: Any) -> dict[str, Any]:
    """`inactive_since` is written null rather than omitted: a missing key matches a `None` filter, then fails response validation."""

    return read_back_document(
        Collection.TEAMS,
        {
            "_id": team_id,
            "name": name,
            "shorthand": shorthand,
            "description": "",
            "full_name": f"{name}-Schule",
            # Off the shorthand, which spells a host whatever the name holds: a space in a name is no domain.
            "website_url": f"https://{shorthand.lower()}.example.net",
            "address": dict(ADDRESS),
            "schulform": None,
            "inactive_since": None,
            "version": 0,
            **fields,
        },
    )


def saison_team_document(saison_id: str, team_id: Any, name: str, shorthand: str, **fields: Any) -> dict[str, Any]:
    """The name and shorthand are the season's own copies, taken at entry."""

    return read_back_document(
        Collection.SAISON_TEAMS,
        {
            "saison_id": saison_id,
            "team_id": team_id,
            "gruppe": "A",
            "austritt": None,
            "trikot_farbe": None,
            "kontakte": None,
            "confirmations": None,
            "name": name,
            "shorthand": shorthand,
            "version": 0,
            **fields,
        },
    )


def spiel_document(*, spiel_id: Any, saison_id: str, spiel_nr: int, spieltag_id: Any, **fields: Any) -> dict[str, Any]:
    """Every nullable key written null, as the draw and a save write them; `spiel_nr` takes no default, being unique per season."""

    return read_back_document(
        Collection.SPIELE,
        {
            "_id": spiel_id,
            "spiel_nr": spiel_nr,
            "saison_id": saison_id,
            "saison_phase": "gruppenphase",
            "spieltag_id": spieltag_id,
            "team1": None,
            "team2": None,
            "team1_quelle": None,
            "team2_quelle": None,
            "date": None,
            "time": None,
            "spielort": None,
            "schiedsrichter": None,
            "ergebnis": None,
            "elfmeterschiessen": None,
            "sonderereignis": None,
            "version": 0,
            **fields,
        },
    )


def joined_spiel_document(spiel: Mapping[str, Any]) -> dict[str, Any]:
    """`spiel` as `build_spiele_pipeline` serves it, each joined name a stand-in unless `spiel` states the one a case reads."""

    def side(stored: Mapping[str, Any] | None) -> dict[str, Any] | None:
        return (
            None
            if stored is None
            else {"name": "Carl-Schurz", "shorthand": "CSX", "gruppe": "A", "austritt": None, "exited": None, "logo_id": None, **stored}
        )

    def ground(stored: Mapping[str, Any] | None) -> dict[str, Any] | None:
        return None if stored is None else {"name": "Sportplatz Ost", "maps_query": "Sportplatz Ost, Frankfurt", "note": None, **stored}

    def schiedsrichter(stored: Mapping[str, Any] | None) -> dict[str, Any] | None:
        return None if stored is None else {"name": "A. Referee", **stored}

    return {
        **spiel,
        "team1": side(spiel.get("team1")),
        "team2": side(spiel.get("team2")),
        "spielort": ground(spiel.get("spielort")),
        "schiedsrichter": schiedsrichter(spiel.get("schiedsrichter")),
        "ansetzung_confirmed": None,
        "for_third_place": False,
    }


def spielbestaetigung_document(spiel: Mapping[str, Any], *, party: Mapping[str, Any], **fields: Any) -> dict[str, Any]:
    """An open, unanswered row as the pass mints it, its snapshot composed from `spiel` by the composer the mint calls."""

    return read_back_document(
        Collection.SPIELBESTAETIGUNGEN,
        {
            "_id": ObjectId(),
            "saison_id": spiel["saison_id"],
            "spiel_id": spiel["_id"],
            "party": dict(party),
            "ansetzung": compose_ansetzung(spiel),
            "deadline": "2026-04-25",
            "asked_at": None,
            "reminded_at": None,
            "answer": None,
            "closed": None,
            "told": None,
            **fields,
        },
    )


def bericht_document(**fields: Any) -> dict[str, Any]:
    """A referee's first, unadopted report of a 1:0 won by `team1`: one named scorer and one caution."""

    return {
        "ergebnis_vorschlag": {"team1_tore": 1, "team2_tore": 0, "elfmeterschiessen": None, "sonderereignis": None},
        "scorers": [{"side": "team1", "spieler_id": ObjectId(), "minute": "23", "eigentor": False}],
        "cards": [{"side": "team2", "spieler_id": ObjectId(), "minute": "45+2", "colour": "gelb"}],
        "remarks": None,
        "sides": {"team1": None, "team2": None},
        "submitted_at": datetime(2026, 3, 15, 20, tzinfo=UTC),
        "adopted": False,
        **fields,
    }


def spielbericht_sides(spiel: Mapping[str, Any]) -> dict[str, Any]:
    """The clubs `spiel` fields, as a report written on it stamps them."""

    return {side: (spiel.get(side) or {}).get("team_id") for side in ("team1", "team2")}


def spielbericht_document(spiel: Mapping[str, Any], **fields: Any) -> dict[str, Any]:
    return read_back_document(
        Collection.SPIELBERICHTE,
        {
            "_id": ObjectId(),
            "saison_id": spiel["saison_id"],
            "spiel_id": spiel["_id"],
            "bericht": bericht_document(sides=spielbericht_sides(spiel)),
            "version": 0,
            **fields,
        },
    )


def aufstellung_document(
    spiel: Mapping[str, Any],
    team_id: Any,
    *,
    starters: Sequence[Any] = (),
    bench: Sequence[Any] = (),
    formation: str = "ohne",
    slots: Sequence[int] | None = None,
) -> dict[str, Any]:
    """One club's line-up for `spiel` as its first save stores it, the starters ahead of the bench and on `slots` where given."""

    spots: list[int | None] = [None] * len(starters) if slots is None else list(slots)

    return read_back_document(
        Collection.AUFSTELLUNGEN,
        {
            "_id": ObjectId(),
            "saison_id": spiel["saison_id"],
            "spiel_id": spiel["_id"],
            "team_id": team_id,
            "formation": formation,
            "spieler": [
                *({"spieler_id": spieler_id, "starts": True, "slot": slot} for spieler_id, slot in zip(starters, spots, strict=True)),
                *({"spieler_id": spieler_id, "starts": False, "slot": None} for spieler_id in bench),
            ],
            "version": 0,
        },
    )


def picture_document(kind: str, owner_id: Any, *, saison_id: str | None = None, **fields: Any) -> dict[str, Any]:
    """One picture as its upload stores it, a match picture given its season's id, its bytes no real JPEG's."""

    return read_back_document(
        Collection.PICTURES,
        {
            "_id": ObjectId(),
            "kind": kind,
            "owner_id": owner_id,
            "saison_id": saison_id,
            "image": b"image",
            "preview": b"preview",
            "reports": [],
            **fields,
        },
    )


def report_document(**fields: Any) -> dict[str, Any]:
    """A picture's open report."""

    return {"reason": "other", "note": None, "email": None, "received_at": datetime(2026, 3, 15, 20, tzinfo=UTC), **fields}


def kontakt_answer_document(seat: str, *, reason: str | None, at: str = "2026-04-01", **fields: Any) -> dict[str, Any]:
    """A seat's decline as its link stores it, proposing another date."""

    return {
        "kind": "declined",
        "at": at,
        "by": {"kind": "kontakt", "seat": seat},
        "vorschlag": {"date": "2026-04-25", "time": "14:00:00"},
        "reason": reason,
        **fields,
    }


def outbox_document(
    key: str, *, to: str, now: datetime, data: FLOutboxData | None = None, reference: FLOutboxReference | None = None, **fields: Any
) -> dict[str, Any]:
    """One owed mail's row as the outbox stores it, its id minted here, a ban notice about no record unless `data` says otherwise."""

    if data is None:
        data = FLBanData(kind="ban", ban_reason="Falsches Geburtsdatum", last_day="2131-12-31")
    owed = OwedMail(key=key, to=to, data=data, reference=reference)
    return read_back_document(Collection.OUTBOX, {"_id": ObjectId(), **row_of(owed, now=now, secret=None, valid_until=None), **fields})


def invitation_document(
    invitation_id: Any, *, saison_id: str, team_id: Any, token: str, sent_at: str | None = None, **fields: Any
) -> dict[str, Any]:
    """One registration link as its mint stores it, live and minted for copying unless `sent_at` says it was mailed."""

    return read_back_document(
        Collection.INVITATIONS,
        {
            "_id": invitation_id,
            **compose_invitation(saison_id=saison_id, team_id=team_id, token=token, sent_at=sent_at),
            **fields,
        },
    )


def spieltag_document(spieltag_id: Any, saison_id: str, position: int, **fields: Any) -> dict[str, Any]:
    """One matchday as the draw inserts it: of the group phase and undated."""

    return read_back_document(
        Collection.SPIELTAGE,
        {
            "_id": spieltag_id,
            "start": None,
            "end": None,
            "position": position,
            "saison_phase": "gruppenphase",
            "saison_id": saison_id,
            "version": 0,
            **fields,
        },
    )


def spielort_document(spielort_id: Any, name: str, *, default_mietpreis: int = 80, **fields: Any) -> dict[str, Any]:
    """One venue as its create stores it, live, searched for by its name in Frankfurt."""

    return read_back_document(
        Collection.SPIELORTE,
        {
            "_id": spielort_id,
            "name": name,
            "address": dict(ADDRESS),
            "maps_query": f"{name}, Frankfurt",
            "default_mietpreis": default_mietpreis,
            "note": None,
            "inactive_since": None,
            "version": 0,
            **fields,
        },
    )


def spieler_document(spieler_id: Any, first_name: str, last_name: str | None, **fields: Any) -> dict[str, Any]:
    """A person as their admission writes them, the record and the date their registration carried."""

    return read_back_document(
        Collection.SPIELER,
        {
            "_id": spieler_id,
            "first_name": first_name,
            "last_name": last_name,
            # One per id, folded as the admission stores it, so two seeded persons never meet on `uniq_spieler_email`.
            "email": f"{spieler_id}@schule.example".lower(),
            "birth_date": "2009-05-04",
            "einwilligung": copy.deepcopy(dict(EINWILLIGUNG)),
            "version": 0,
            **fields,
        },
    )


def new_schule_document(team_name: str, **fields: Any) -> dict[str, Any]:
    """The school block of an application naming a school the league does not hold yet, named as `team_document` names one."""

    return {
        "team_name": team_name,
        "full_name": f"{team_name}-Schule",
        "schulform": None,
        "address": dict(ADDRESS),
        "website_url": None,
        **fields,
    }


def minted_confirmations(*, hashes: Mapping[str, str], today: str) -> dict[str, Any]:
    """An application's three seats as the hand-out of each seat's mail left them: one live link each, mailed `today`."""

    entries = compose_confirmations(kontakte={seat: {} for seat in KONTAKT_SEATS}, today=today, unmailed=())

    return {seat: {**entry, "token_hashes": [hashes[seat]]} for seat, entry in entries.items()}


def row_confirmations(*, hashes: Mapping[str, str], today: str) -> dict[str, Any]:
    """A season row's three seats as the hand-out of each seat's mail left them: one live link each, mailed `today`."""

    return {seat: {**compose_kontakt_confirmation(today=today), "token_hashes": [hashes[seat]]} for seat in KONTAKT_SEATS}


def bewerbung_document(
    bewerbung_id: Any,
    saison_id: str,
    status: str,
    *,
    kontakte: Mapping[str, Any],
    submitted_at: str,
    confirmation_deadline: str | None = None,
    team_id: Any = None,
    schule: Mapping[str, Any] | None = None,
    link_prefix: str | None = None,
    sent_at: str | None = None,
    **fields: Any,
) -> dict[str, Any]:
    """A stored application, each link minted from `<link_prefix>-<seat>` on `sent_at`, by default the id and the submission day."""

    prefix = str(bewerbung_id) if link_prefix is None else link_prefix
    minted = sent_at or submitted_at
    confirmations = (
        fields.pop("confirmations")
        if "confirmations" in fields
        else minted_confirmations(hashes={seat: hash_token(f"{prefix}-{seat}") for seat in KONTAKT_SEATS}, today=minted)
    )

    return read_back_document(
        Collection.BEWERBUNGEN,
        {
            "_id": bewerbung_id,
            "version": 0,
            "saison_id": saison_id,
            "submitted_at": submitted_at,
            "status": status,
            "team_id": team_id,
            "schule": None if schule is None else dict(schule),
            "kontakte": dict(kontakte),
            "trikot": {"existing_set": "none", "wunschfarbe": "rot"},
            "kader": {"expected_size": 14, "good_spieler": 3},
            "stufengroesse": 96,
            "wunschgegner": None,
            "decision": None,
            # `confirmation_deadline` every seat's day at once, each seat's own otherwise, as the mint gave it.
            "confirmations": {
                seat: {**entry, "deadline": confirmation_deadline or entry.get("deadline") or confirmation_deadline_from(today=minted)}
                if isinstance(entry, Mapping)
                else entry
                for seat, entry in confirmations.items()
            },
            "idempotency_key": str(bewerbung_id),
            **fields,
        },
    )


def registrierung_document(
    registrierung_id: Any,
    email: str,
    *,
    saison_id: str,
    team_id: Any,
    first_name: str,
    last_name: str,
    token: str,
    submitted_at: str,
    deadline: str,
    position: str | None = None,
    nummer: str | None = None,
    stufe: str | None = None,
    confirmed: Mapping[str, Any] | None = None,
    **fields: Any,
) -> dict[str, Any]:
    """A registration as the submission leaves it and, given the composer's keywords in `confirmed`, as its pupil's confirmation does."""

    document = {
        "_id": registrierung_id,
        **compose_registrierung(
            saison_id=saison_id,
            team_id=team_id,
            first_name=first_name,
            last_name=last_name,
            email=email,
            position=position,
            nummer=nummer,
            stufe=stufe,
            confirmation={**compose_confirmation(today=submitted_at, deadline=deadline, mailed=True), "token_hashes": [hash_token(token)]},
            today=submitted_at,
        ),
        "idempotency_key": str(registrierung_id),
    }
    if confirmed is not None:
        document.update(compose_confirmation_update(**confirmed)["$set"])

    return read_back_document(Collection.REGISTRIERUNGEN, {**document, **fields})


def kontaktperson_document(
    first_name: str,
    *,
    confirmed_at: str | None = None,
    einwilligung: Mapping[str, Any] | None = None,
    at: str | None = None,
    **fields: Any,
) -> dict[str, Any]:
    """One contact seat as its seating stores it, or, given `confirmed_at`, as its person's confirmation left it, `einwilligung` laid over."""

    seated = compose_einwilligung(today="2026-03-20")
    if confirmed_at is None:
        block = {**seated, **(einwilligung or {})}
    elif not confirmed_at:
        # A blank stamp, which only a hand edit stores and every reader takes for none: nobody answered.
        block = {**seated, "confirmed_at": confirmed_at, **(einwilligung or {})}
    else:
        # As the confirmation answers the seat: every choice with its evidence.
        block = {**seated, "confirmed_at": confirmed_at, **(einwilligung or {})}
        if EVIDENCE not in block:
            receipt_at = at if at is not None else confirmed_instant(confirmed_at)
            block[EVIDENCE] = {choice: {"at": receipt_at, "text_version": SEAT_TEXT_VERSION} for choice in FLSeatChoices.model_fields}

    return {
        "first_name": first_name,
        "last_name": f"{first_name}-Mustermann",
        "email": f"{first_name.lower()}@example.com",
        "phone": "+49 171 3920000",
        "birth_date": None if confirmed_at is None else "1984-05-09",
        "einwilligung": block,
        **fields,
    }


def confirmed_kenntnisnahme(*, date: str = "2026-01-15", confirmed_at: str = "2026-01-16") -> dict[str, Any]:
    """A seat's record as its applicant's seating and then its own person's confirmation left it, for a seat a case spells itself."""

    return dict(kontaktperson_document("Kenntnis", confirmed_at=confirmed_at, einwilligung={"date": date})["einwilligung"])


def ban_document(address: str, **fields: Any) -> dict[str, Any]:
    """One ban as the shipped write stores it."""

    return read_back_document(
        Collection.BAN_LIST,
        {
            "_id": ObjectId(),
            "address": league_address(address),
            "ban_reason": "Falsches Geburtsdatum bei der Anmeldung",
            "created_at": "2026-03-15",
            **fields,
        },
    )


def grant_document(address: str, admin_tier: str, *, effective_from: datetime, **fields: Any) -> dict[str, Any]:
    """One grant as an addition writes it."""

    return read_back_document(
        Collection.GRANTS,
        {"_id": ObjectId(), "address": league_address(address), "admin_tier": admin_tier, "effective_from": effective_from, **fields},
    )


def action_log_document(action: str, *, by: str, at: datetime, **fields: Any) -> dict[str, Any]:
    """One act's row as `record_act` writes it, about no record and no team unless `fields` names one."""

    return read_back_document(
        Collection.ACTION_LOG,
        {
            "_id": ObjectId(),
            "at": at,
            "by": by,
            "team": None,
            "action": action,
            "record_id": None,
            "saison_id": None,
            "spiel_nr": None,
            "label": None,
            "count": None,
            "trace_id": "made-up",
            **fields,
        },
    )


def mailbox_anchor_document(address: str, *, anchored_at: datetime) -> dict[str, Any]:
    """The anchor one public press left on `address`'s mailbox, as `anchor_mailboxes_in_db` upserts it."""

    (anchor_id,) = mailbox_anchor_ids(addresses=[address])
    return read_back_document(Collection.MAILBOX_ANCHORS, {"_id": anchor_id, ANCHOR_FIELD: 1, "anchored_at": anchored_at})


def saison_spieler_document(spieler_id: Any, saison_id: str, team_id: Any, **fields: Any) -> dict[str, Any]:
    """A live row carries an explicit null `inactive_since`, which is the shape a write leaves and what a `$match` reads."""

    return read_back_document(
        Collection.SAISON_SPIELER,
        {
            "spieler_id": spieler_id,
            "saison_id": saison_id,
            "team_id": team_id,
            "is_nachnominiert": False,
            "rolle": None,
            "stufe": "Q2",
            "position": "Angriff",
            "nummer": None,
            "inactive_since": None,
            # Released, unless a case about a waiting row passes null.
            "released_on": "2026-08-01",
            "version": 0,
            **fields,
        },
    )


def own_einwilligung_document(*, text_version: str, confirmed_at: str, at: str | None = None, **fields: Any) -> dict[str, Any]:
    """A pupil's or a referee's consent as their own confirmation left it, giving the name on the website alone, evidenced at `at`."""

    choices = schiedsrichter_choices if text_version == SCHIEDSRICHTER_TEXT_VERSION else person_choices
    born = compose_initial(
        confirmed_at=confirmed_at,
        chosen=choices(website_name=True),
        at=at if at is not None else confirmed_instant(confirmed_at),
        text_version=text_version,
    )

    return {**born, **fields}


def schiedsrichter_document(
    schiedsrichter_id: Any,
    *,
    email: str,
    name: str | None,
    default_payment: int | None,
    einwilligung: Mapping[str, Any] | None,
    **fields: Any,
) -> dict[str, Any]:
    """One referee row, `einwilligung=None` the row before the person's confirmation and `name=None` one holding no name.

    `name` is split at its last run of whitespace into the two stored names.
    """

    first_name, last_name = (None, None) if name is None else name.rsplit(maxsplit=1)

    return read_back_document(
        Collection.SCHIEDSRICHTER,
        {
            "_id": schiedsrichter_id,
            "first_name": first_name,
            "last_name": last_name,
            "team_id": None,
            "default_payment": default_payment,
            "kontakt": {"phone": "+49 69 90009202", "email": email},
            "schein_expires_on": None,
            "entered_by_team_id": None,
            "inactive_since": None,
            # The create's link block, owed so far ahead that no clock runs, unless `fields` names another.
            **compose_mint_update(today="2199-01-01"),
            "einwilligung": None if einwilligung is None else dict(einwilligung),
            "birth_date": None,
            "version": 0,
            **fields,
        },
    )


def confirmed_schiedsrichter_document(schiedsrichter_id: Any, email: str, name: str, *, confirmed_at: str, **fields: Any) -> dict[str, Any]:
    """A referee who confirmed their own record at `confirmed_at`; `einwilligung=None` is one who never did."""

    return schiedsrichter_document(
        schiedsrichter_id,
        email=email,
        name=name,
        default_payment=20,
        **{"einwilligung": own_einwilligung_document(text_version=SCHIEDSRICHTER_TEXT_VERSION, confirmed_at=confirmed_at), **fields},
    )


def kontakte_document(**seats: Any) -> dict[str, Any]:
    """A block of three seats, each empty unless named, and no seat held twice unless `trainer_is_also` says so."""

    return {**dict.fromkeys(KONTAKT_SEATS), "trainer_is_also": None, **seats}


def registrierung_confirmed(*, birth_date: str, today: str, at: str, **given: bool) -> dict[str, Any]:
    """`registrierung_document`'s `confirmed` for a pupil's confirmation, granting what `given` names."""

    return {"birth_date": birth_date, "chosen": person_choices(**given), "text_version": SPIELER_TEXT_VERSION, "today": today, "at": at}


def pupils_registrierung_document(
    registrierung_id: Any, email: str, *, saison_id: str, team_id: Any, token: str, confirmed: bool, **fields: Any
) -> dict[str, Any]:
    """One pupil's registration as the submission leaves it and, where `confirmed`, as their own confirmation then does."""

    return registrierung_document(
        registrierung_id,
        email,
        saison_id=saison_id,
        team_id=team_id,
        first_name="Rita",
        last_name="Registriert",
        token=token,
        submitted_at="2026-01-02",
        deadline="2026-01-09",
        position="Mittelfeld",
        nummer="17",
        stufe="Q1",
        confirmed=registrierung_confirmed(birth_date="2009-05-04", today="2026-01-03", at="2026-01-03T08:00:00+00:00", website_name=False)
        if confirmed
        else None,
        **fields,
    )


def address_change_document(
    *,
    address: str,
    email: str,
    token_hash: str | None,
    day: str,
) -> dict[str, Any]:
    """A live change's record as a start inserts it at noon of `day` in Germany, `token_hash` the new mailbox's link or none handed out yet."""

    started = datetime.fromisoformat(f"{day}T12:00:00").replace(tzinfo=ZoneInfo("Europe/Berlin"))

    return read_back_document(
        Collection.ADDRESS_CHANGES,
        {
            **compose_record(address=address, email=email, now=started),
            "token_hashes": [] if token_hash is None else [token_hash],
            "stop": {"token_hashes": [hash_token(f"stop-{token_hash}")]},
        },
    )
