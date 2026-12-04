import { PUBLIC_COPY } from "@/core/copy/public";
import { COPY } from "@/core/copy/shared";
import { positionChoices, stufeChoices } from "@/features/spieler/options";
import { EinwilligungLine } from "@/kit/EinwilligungLine";
import { Section } from "@/kit/Section";
import { Select } from "@/kit/Select";
import { TextField } from "@/kit/TextField";

import type { EinwilligungLine as Line } from "@/core/einwilligungWordings";
import type { FLSpielerStufe } from "@/core/generated/client/types";

const WORDS = PUBLIC_COPY.registrierung;
const KADER = COPY.kader;

/** The objection stands over the box, so it is read before anything is typed. */
export function RegistrierungFields({
  stufen,
  objection,
}: {
  /** The season's own Stufen, since a choice the write refuses is never offered. */
  stufen: readonly FLSpielerStufe[];
  objection: Line;
}) {
  return (
    <>
      <EinwilligungLine line={objection} />
      <Section title={WORDS.box}>
        <TextField
          label={COPY.shared.firstName}
          name="first_name"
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
      </Section>
    </>
  );
}
