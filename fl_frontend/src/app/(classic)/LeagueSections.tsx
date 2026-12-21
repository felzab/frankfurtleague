import { connection } from "next/server";

import { COPY } from "@/core/copy/shared";
import { ORGANISERS } from "@/core/league";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { InfoCards } from "@/kit/InfoCards";
import { LandingSection } from "@/kit/LandingSection";
import { Organisers } from "@/kit/Organisers";
import { Pillars } from "@/kit/Pillars";
import { StepsLine } from "@/kit/StepsLine";

import { readLanding } from "./landing";

import type { ComponentProps } from "react";
import type { LandingSaison } from "./landing";

const words = SERVER_COPY.landing;

const SPIELORDNUNG = { href: ROUTES.spielordnung.path(), label: COPY.page.spielordnung };

/**
 * The season the site is on, whose rules the league's sentences follow, `null` before the league's first: read on a
 * request, as the landing's own read is, so the build reaches no backend.
 */
export async function saisonOnRequest(): Promise<LandingSaison | null> {
  await connection();
  return (await readLanding()).saison;
}

export async function PillarsSection() {
  const saison = await saisonOnRequest();
  return (
    <LandingSection
      eyebrow={words.pillars.eyebrow}
      title={words.pillars.title}>
      <Pillars
        items={[
          { glyph: "pupils", title: words.about.who.title, text: [words.about.who.text] },
          { glyph: "play", title: words.about.rules.title, text: words.about.rules.text(saison?.points.kind ?? null, SPIELORDNUNG) },
          { glyph: "proceeds", title: words.about.purpose.title, text: [words.about.purpose.text] },
        ]}
      />
    </LandingSection>
  );
}

export function SaisonSection() {
  return (
    <LandingSection
      eyebrow={words.saisonCourse.eyebrow}
      title={words.saisonCourse.title}>
      <StepsLine
        items={[
          { title: COPY.shared.phase.gruppenphase, text: words.saisonCourse.gruppenphase },
          { title: COPY.shared.kORunde, text: words.saisonCourse.kORunde },
          { title: SERVER_COPY.saison.platz3, text: words.saisonCourse.platz3 },
          { title: COPY.shared.phase.finale, text: words.saisonCourse.finale },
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
