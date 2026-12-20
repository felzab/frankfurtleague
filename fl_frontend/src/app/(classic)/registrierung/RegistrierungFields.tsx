import { PUBLIC_COPY } from "@/core/copy/public";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { REGISTRIERUNG_MIN_AGE } from "@/features/registrierungen/constants";
import { positionChoices, stufeChoices } from "@/features/spieler/options";
import { Checkbox } from "@/kit/Checkbox";
import { EinwilligungLine } from "@/kit/EinwilligungLine";
import { Section } from "@/kit/Section";
import { Select } from "@/kit/Select";
import { TextField } from "@/kit/TextField";

import type { FLSpielerStufe } from "@/core/generated/client/types";

const WORDS = PUBLIC_COPY.registrierung;
const KADER = COPY.kader;

/** The line under the Spielordnung's box, which names it by its id; the form holds one. */
const SPIELORDNUNG_LINE = "registrierung-spielordnung";

export function RegistrierungFields({
  stufen,
}: {
  /** The season's own Stufen, since a choice the write refuses is never offered. */
  stufen: readonly FLSpielerStufe[];
}) {
  return (
    <Section title={WORDS.box}>
      <TextField
        label={COPY.shared.firstName}
        name="first_name"
        description={COPY.shared.ageFloor(REGISTRIERUNG_MIN_AGE)}
        kind="text"
        autofill="given-name"
      />
      <TextField
        label={COPY.shared.lastName}
        name="last_name"
        kind="text"
        autofill="family-name"
      />
      <TextField
        label={COPY.shared.emailAddress}
        name="email"
        description={WORDS.ownAddress}
        kind="email"
        autofill="email"
      />
      <TextField
        label={WORDS.nummer}
        name="nummer"
        holds={5}
        kind="digits"
      />
      <Select
        label={KADER.position}
        name="position"
        options={positionChoices()}
      />
      <Select
        label={KADER.stufe}
        name="stufe"
        options={stufeChoices(stufen)}
      />
      {/* The last field before the press, its page opening beside the form so nothing typed is lost. */}
      <Checkbox
        label={WORDS.spielordnung}
        aria-describedby={SPIELORDNUNG_LINE}
        name="spielordnung_accepted"
      />
      <EinwilligungLine
        id={SPIELORDNUNG_LINE}
        line={SERVER_COPY.registrierung.more({ href: ROUTES.spielordnung.path(), label: COPY.page.spielordnung })}
        newTab
      />
    </Section>
  );
}
