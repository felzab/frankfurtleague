import { ADMIN_COPY } from "@/core/copy/admin";
import { COPY } from "@/core/copy/shared";
import { gruppeOptions, trikotOptions } from "@/features/teams/options";
import { SHORTHAND_LENGTH, trikotFarbeLabel } from "@/features/teams/team";
import { Callout } from "@/kit/Callout";
import { FieldGroup } from "@/kit/FieldGroup";
import { Select } from "@/kit/Select";
import { TextField } from "@/kit/TextField";

import type { FLBewerbungGruppeOffer, FLTrikotFarbe } from "@/core/generated/client/types";

export type AcceptSubject = {
  wish: FLTrikotFarbe;
  /** Whether the application brings a school of its own, whose address the club takes, a club it revives included. */
  newSchool: boolean;
  /** The club's code, `null` for a new school no club bears the name of, whose code this acceptance sets. */
  shorthand: string | null;
};

/** Each box posts under the name `acceptBewerbung` reads. */
export function AcceptFields({
  subject: { wish, newSchool, shorthand },
  gruppen,
  taken,
  picked,
}: {
  subject: AcceptSubject;
  gruppen: readonly FLBewerbungGruppeOffer[];
  taken: readonly string[];
  /** What an earlier pass over the card chose, which it opens on. */
  picked?: { gruppe: string; trikot_farbe: string; shorthand: string };
}) {
  const fields = (
    <>
      <TextField
        label={COPY.team.shorthand}
        // A listed club's code is its record's own, shown read-only and posted by no name: the acceptance takes none for a
        // known club, which keeps the one it holds.
        name={shorthand === null ? "shorthand" : undefined}
        holds={5}
        kind="text"
        isLocked={shorthand !== null}
        description={shorthand === null ? COPY.team.shorthandDescription(SHORTHAND_LENGTH) : COPY.team.shorthandFixed}
        defaultValue={shorthand ?? picked?.shorthand ?? ""}
      />
      {newSchool && (
        <Callout
          tone="info"
          text={ADMIN_COPY.addressPublicOnZusage}
        />
      )}
    </>
  );
  const colour = picked?.trikot_farbe ?? wish;
  return (
    <>
      <Select
        label={COPY.team.gruppe}
        name="gruppe"
        options={gruppeOptions(
          gruppen.map(({ gruppe, free }) => ({ gruppe, full: free <= 0 })),
          null,
        )}
        defaultValue={picked?.gruppe ?? null}
      />
      <Select
        label={COPY.team.trikotFarbe}
        name="trikot_farbe"
        options={trikotOptions(taken)}
        defaultValue={taken.includes(colour) ? "" : colour}
        description={ADMIN_COPY.bewerbung.wish(trikotFarbeLabel(wish))}
      />
      {shorthand === null ? <FieldGroup name={ADMIN_COPY.newSchool}>{fields}</FieldGroup> : fields}
    </>
  );
}
