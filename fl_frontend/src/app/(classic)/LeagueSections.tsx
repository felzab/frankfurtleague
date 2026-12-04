import { COPY } from "@/core/copy/shared";
import { ORGANISERS } from "@/core/league";
import { SERVER_COPY } from "@/core/serverCopy";
import { InfoCards } from "@/kit/InfoCards";
import { LandingSection } from "@/kit/LandingSection";
import { Organisers } from "@/kit/Organisers";
import { Pillars } from "@/kit/Pillars";
import { StepsLine } from "@/kit/StepsLine";

import type { ComponentProps } from "react";

const words = SERVER_COPY.landing;

export function PillarsSection() {
  return (
    <LandingSection
      eyebrow={words.pillars.eyebrow}
      title={words.pillars.title}>
      <Pillars
        items={[
          { glyph: "pupils", ...words.about.who },
          { glyph: "play", ...words.about.rules },
          { glyph: "proceeds", ...words.about.purpose },
        ]}
      />
    </LandingSection>
  );
}

export function SeasonSection() {
  return (
    <LandingSection
      eyebrow={words.season.eyebrow}
      title={words.season.title}>
      <StepsLine
        items={[
          { title: COPY.shared.phase.gruppenphase, text: words.season.gruppenphase },
          { title: COPY.shared.kORunde, text: words.season.kORunde },
          { title: SERVER_COPY.season.thirdPlace, text: words.season.platz3 },
          { title: COPY.shared.phase.finale, text: words.season.finale },
        ]}
      />
      <InfoCards items={[words.about.spielorte, words.about.admission, words.about.safety]} />
    </LandingSection>
  );
}

export function OrganisersSection({ more }: Pick<ComponentProps<typeof LandingSection>, "more">) {
  return (
    <LandingSection
      eyebrow={words.organisers.eyebrow}
      title={words.organisers.title}
      more={more}>
      <Organisers
        people={ORGANISERS.map((person) => ({
          name: { record: person.name },
          role: "amt" in person ? { record: person.amt } : words.organisers.role[person.role],
        }))}
      />
    </LandingSection>
  );
}
