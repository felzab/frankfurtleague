"""The handles a person's records are read and written through, one bundle per path, each its own class dependency.

No handler wires them by hand, so a reader or a write left short of one is a type error rather than a list answered
empty or a record left standing. Each field takes the per-collection dependency every route takes, so an override of
one collection reaches it.
"""

from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends

from app.core.dependencies import (
    ActionLogCollection,
    AddressChangeCollection,
    AufstellungenCollection,
    BewerbungenCollection,
    BewerbungenReadCollection,
    GrantsCollection,
    MailboxAnchorsCollection,
    OutboxCollection,
    RegistrierungenCollection,
    RegistrierungenReadCollection,
    SaisonSpielerCollection,
    SaisonTeamsCollection,
    SaisonTeamsReadCollection,
    SchiedsrichterCollection,
    SchiedsrichterReadCollection,
    SpielberichteCollection,
    SpielbestaetigungenCollection,
    SpieleCollection,
    SpielerCollection,
    SpielerReadCollection,
)


@dataclass(frozen=True, kw_only=True)
class RecordCollections:
    saison_teams_collection: SaisonTeamsReadCollection
    spieler_collection: SpielerReadCollection
    schiedsrichter_collection: SchiedsrichterReadCollection
    bewerbungen_collection: BewerbungenReadCollection
    registrierungen_collection: RegistrierungenReadCollection


SubjectLookup = Annotated[RecordCollections, Depends()]


@dataclass(frozen=True, kw_only=True)
class ErasureCollections:
    """Every collection an erasure of one address writes or reads, handed from the route to each step as one argument."""

    spieler_collection: SpielerCollection
    saison_spieler_collection: SaisonSpielerCollection
    saison_teams_collection: SaisonTeamsCollection
    bewerbungen_collection: BewerbungenCollection
    schiedsrichter_collection: SchiedsrichterCollection
    spiele_collection: SpieleCollection
    spielbestaetigungen_collection: SpielbestaetigungenCollection
    spielberichte_collection: SpielberichteCollection
    aufstellungen_collection: AufstellungenCollection
    registrierungen_collection: RegistrierungenCollection
    action_log_collection: ActionLogCollection
    grants_collection: GrantsCollection
    outbox_collection: OutboxCollection
    address_changes_collection: AddressChangeCollection

    @property
    def records(self) -> RecordCollections:
        """The five a person's records are judged by, the same handles read-only."""

        return RecordCollections(
            saison_teams_collection=self.saison_teams_collection,
            spieler_collection=self.spieler_collection,
            schiedsrichter_collection=self.schiedsrichter_collection,
            bewerbungen_collection=self.bewerbungen_collection,
            registrierungen_collection=self.registrierungen_collection,
        )


ErasureHandles = Annotated[ErasureCollections, Depends()]


@dataclass(frozen=True, kw_only=True)
class MoveCollections:
    """Every collection an address change's effect writes or reads, handed from the route to the move as one argument."""

    address_changes_collection: AddressChangeCollection
    spieler_collection: SpielerCollection
    schiedsrichter_collection: SchiedsrichterCollection
    saison_teams_collection: SaisonTeamsCollection
    bewerbungen_collection: BewerbungenCollection
    registrierungen_collection: RegistrierungenCollection
    grants_collection: GrantsCollection
    outbox_collection: OutboxCollection
    action_log_collection: ActionLogCollection
    mailbox_anchors_collection: MailboxAnchorsCollection

    @property
    def records(self) -> RecordCollections:
        """The five the address's holdings are judged by, the same handles read-only."""

        return RecordCollections(
            saison_teams_collection=self.saison_teams_collection,
            spieler_collection=self.spieler_collection,
            schiedsrichter_collection=self.schiedsrichter_collection,
            bewerbungen_collection=self.bewerbungen_collection,
            registrierungen_collection=self.registrierungen_collection,
        )


MoveHandles = Annotated[MoveCollections, Depends()]
