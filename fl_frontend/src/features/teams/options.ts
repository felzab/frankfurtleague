import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { FLSchulform } from "@/core/generated/client/types";

import { trikotFarbeOptions } from "./trikotFarbeOptions";

import type { FLGruppenNames, FLTeamEntryTeam, FLTeamGruppeOffer } from "@/core/generated/client/types";
import type { Option } from "@/kit/OptionList";

/** The empty box's entry: a club need name neither, and a value the record lacks stays choosable again. */
const NONE: Option = { id: "", label: COPY.shared.notProvided };

export const schulformOptions = (): readonly Option[] => [
  NONE,
  ...Object.values(FLSchulform).map((id) => ({ id, label: COPY.team.schulformOption[id] })),
];

/**
 * A season's groups, a full one closed with its note; `own`, the group a club stands in, stays open, the club's own row
 * filling it being no reason to close it.
 */
export const gruppeOptions = (offers: readonly FLTeamGruppeOffer[], own: FLGruppenNames | null): readonly Option[] =>
  offers.map(({ gruppe, full }) => {
    const option = { id: gruppe, label: COPY.shared.saisonPages.gruppe(gruppe) };
    return full && gruppe !== own ? { ...option, isDisabled: true, note: ADMIN_COPY.team.gruppeFull } : option;
  });

/**
 * The kit colours as the public form lists them, after the empty entry, which stays open and has no swatch: a club
 * without a colour takes none.
 */
export const trikotOptions = (taken: readonly string[]): readonly Option[] => [NONE, ...trikotFarbeOptions(taken)];

/**
 * A referee's „Team“ box: „Keines“ first, since a referee may belong to no club, then each club the referee read
 * serves, its own retired club among them, so a stored club always stands in the box.
 */
export const schiedsrichterTeamOptions = (teams: readonly FLTeamEntryTeam[]): readonly Option[] => [
  { id: "", label: ADMIN_COPY.schiedsrichter.noTeam },
  ...teams.map((team) => ({ id: team.id, label: { record: team.name } })),
];
