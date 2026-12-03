from dataclasses import dataclass

from app.api.saisons.schemas import FLSaisonRules
from app.api.spiele.schemas import KNOCKOUT_PHASES, MAX_QUALIFIERS, MIN_QUALIFIERS
from app.shared.schemas.literals import FLSaisonPhase


@dataclass(frozen=True)
class PhaseSchedule:
    """One phase of a season: how many matchdays it takes and how many matches each one holds."""

    phase: FLSaisonPhase
    spieltage: int
    spiele_per_spieltag: int


def gruppe_spieltage(teams_per_gruppe: int) -> int:
    """How many matchdays a single round robin of `teams_per_gruppe` teams takes, an odd group taking one more for its bye."""

    if teams_per_gruppe < 2:
        return 0
    return teams_per_gruppe - 1 if teams_per_gruppe % 2 == 0 else teams_per_gruppe


def gruppe_spiele_per_spieltag(number_of_gruppen: int, teams_per_gruppe: int) -> int:
    """How many matches one group matchday holds across every group, an odd group pairing all but the team on its bye."""

    return number_of_gruppen * (teams_per_gruppe // 2)


def qualifier_count(rules: FLSaisonRules) -> int:
    return rules.number_of_gruppen * rules.qualifiers_per_gruppe


def knockout_phases_for(qualifiers: int) -> tuple[FLSaisonPhase, ...]:
    """The rounds a bracket of `qualifiers` teams plays, in playing order.

    Read from the end of `KNOCKOUT_PHASES`, which lets a phase be added at the wide end without
    renaming a round anybody plays. Empty for anything not a power of two in range.
    """

    if qualifiers < MIN_QUALIFIERS or qualifiers > MAX_QUALIFIERS or qualifiers & (qualifiers - 1) != 0:
        return ()

    rounds = qualifiers.bit_length() - 1
    return KNOCKOUT_PHASES[-rounds:]


def schedule_for(rules: FLSaisonRules) -> tuple[PhaseSchedule, ...]:
    """The whole season, phase by phase, in playing order.

    A rules combination with no bracket contributes no knockout phases rather than raising.
    """

    schedule = [
        PhaseSchedule(
            phase="gruppenphase",
            spieltage=gruppe_spieltage(rules.teams_per_gruppe),
            spiele_per_spieltag=gruppe_spiele_per_spieltag(rules.number_of_gruppen, rules.teams_per_gruppe),
        )
    ]

    remaining = qualifier_count(rules)
    for phase in knockout_phases_for(remaining):
        # The Finale's matchday also holds the match for third place, which every bracket plays.
        spiele = remaining // 2 + (1 if phase == "finale" else 0)
        schedule.append(PhaseSchedule(phase=phase, spieltage=1, spiele_per_spieltag=spiele))
        remaining //= 2

    return tuple(schedule)
