from collections.abc import Mapping, Sequence
from typing import Any, NamedTuple

from app.api.invitations.schemas import FLInvitationSkipReason
from app.api.outbox.schemas import FLInvitationData, FLOutboxReference, FLOutboxTeam
from app.api.outbox.services import OwedMail
from app.core.collections import Collection
from app.core.exceptions import APIError, link_invalid
from app.shared.einwilligung import seat_is_confirmed
from app.shared.links import deadline_passed
from app.shared.schemas.literals import KONTAKT_SEATS, FLKontaktSeat


def find_unknown_invitation_refusal(*, invitation_raw: Mapping[str, Any] | None) -> APIError | None:
    """`link_invalid`: the link value the visitor presented opens no live invite, as every dead link answers."""

    if invitation_raw is not None:
        return None

    return link_invalid()


# The partial filter `uniq_invitation_live` is built on, spelled as it is: a read spelled as an equality with `None`
# scans every invite, though the required key makes the two select the same rows.
LIVE_INVITATION: Mapping[str, Any] = {"revoked_at": {"$type": "null"}}


def build_live_team_filter(*, saison_id: str, team_id: Any) -> Mapping[str, Any]:
    """The live invite of one team and season, which `uniq_invitation_live` makes at most one row."""

    return {"saison_id": saison_id, "team_id": team_id, **LIVE_INVITATION}


def build_replaced_mailed_filter(*, saison_id: str, team_id: Any) -> Mapping[str, Any]:
    """One team's revoked links of a season that were mailed, whose seats a later link's mail tells they no longer open."""

    return {"saison_id": saison_id, "team_id": team_id, "revoked_at": {"$type": "string"}, "sent_at": {"$type": "string"}}


def build_live_invitation_filter(*, token: str) -> Mapping[str, Any]:
    """The live invite a presented link opens, or nothing: a token alone also finds the row a reissue replaced, whose link is spent."""

    return {"token": token, **LIVE_INVITATION}


def compose_invitation(*, saison_id: str, team_id: Any, token: str, sent_at: str | None) -> dict[str, Any]:
    """One live row, which its mails and the team's own page both read the link off."""

    return {
        "saison_id": saison_id,
        "team_id": team_id,
        "token": token,
        "revoked_at": None,
        # Today where the same write owes the link's mails, as the season's press does, and null where nothing is mailed yet.
        "sent_at": sent_at,
    }


def compose_sent_update(*, today: str) -> Mapping[str, Any]:
    """What owing a live link's mails to its seats writes on the row: the day, served as the day it was sent."""

    return {"$set": {"sent_at": today}}


def compose_revocation_update(*, today: str) -> Mapping[str, Any]:
    """What revoking writes, the row staying, since a reissue's history is what says which link a bounce was about."""

    return {"$set": {"revoked_at": today}}


def invitation_is_sent(invitation_raw: Mapping[str, Any] | None) -> bool:
    """Whether this live link was mailed, by its stored day and never the Postausgang, whose row the retention erases."""

    return invitation_raw is not None and invitation_raw.get("sent_at") is not None


class InvitationRecipient(NamedTuple):
    """One mailbox a link goes to, and the seat it is addressed as."""

    seat: FLKontaktSeat
    email: str


def confirmed_recipients(*, kontakte: Mapping[str, Any] | None, seats: Sequence[FLKontaktSeat] = KONTAKT_SEATS) -> list[InvitationRecipient]:
    """The proven mailboxes of the seats named, one entry per stored address, each the fold every payload stores."""

    recipients: list[InvitationRecipient] = []
    seen: set[str] = set()

    for seat in seats:
        entry = (kontakte or {}).get(seat)
        if not seat_is_confirmed(entry):
            continue

        address = str(entry.get("email") or "")
        if not address or address in seen:
            continue

        seen.add(address)
        recipients.append(InvitationRecipient(seat=seat, email=address))

    return recipients


class InvitationMailPlan(NamedTuple):
    """What one team's row says, before anything is minted."""

    recipients: list[InvitationRecipient]
    skipped: FLInvitationSkipReason | None


def plan_invitation_mail(*, austritt: Any, kontakte: Mapping[str, Any] | None, invitation_raw: Mapping[str, Any] | None) -> InvitationMailPlan:
    """Who this team's link goes to, or why it is skipped."""

    # The record's presence, never its `type` and never a flag beside it: a team is out of the
    # season by either route, and a skip naming the contact block would send somebody to repair it.
    if austritt is not None:
        return InvitationMailPlan([], "austritt_entered")

    # Its day, never the row's presence, so a live link nobody was sent is still mailed; ahead of the seats, since a
    # sent link is never mailed again and a missing address over one would send somebody to repair what no press reads.
    if invitation_is_sent(invitation_raw):
        return InvitationMailPlan([], "already_sent")

    if kontakte is None:
        return InvitationMailPlan([], "no_kontakt_block")

    recipients = confirmed_recipients(kontakte=kontakte)
    if not recipients:
        return InvitationMailPlan([], "no_confirmed_kontaktperson")

    return InvitationMailPlan(recipients, None)


def invitation_reference(invitation_id: Any) -> FLOutboxReference:
    """The invite a mail is about, naming no seat, since every recipient is mailed the team's one link and its state is the invite's."""

    return FLOutboxReference(collection=Collection.INVITATIONS, id=invitation_id, seat=None)


def owed_invitation_mails(
    *,
    invitation_id: Any,
    token: str,
    team_id: Any,
    team_name: str,
    saison_id: str,
    recipients: Sequence[InvitationRecipient],
    occasion: str,
    # Required, so no caller mails a replacing link without saying whether a mailed one died.
    replaces_mailed_link: bool,
    # The season's window, which a season sending links holds.
    registrierung: Mapping[str, Any],
    today: str,
) -> list[OwedMail]:
    """One mail per confirmed seat, each keyed by the invite, the occasion and the seat, so a replayed write owes nothing twice."""

    ends_on = None if deadline_passed(deadline=registrierung["end"], today=today) else registrierung["end"]

    return [
        OwedMail(
            key=f"{Collection.INVITATIONS}/{invitation_id}/{occasion}/{person.seat}",
            to=person.email,
            data=FLInvitationData(
                kind="invitation",
                team=team_name,
                saison_id=saison_id,
                token=token,
                replaces_mailed_link=replaces_mailed_link,
                registrierung_ends_on=ends_on,
            ),
            reference=invitation_reference(invitation_id),
            # Its club, so a seat its holder left before the hand-out is sent no team's link.
            team=FLOutboxTeam(saison_id=saison_id, team_id=team_id),
        )
        for person in recipients
    ]
