import { KOSTENBEITRAG_EUROS, SCHIEDSRICHTER_MIN_AGE } from "@/core/bounds";
import { COPY } from "@/core/copy/shared";
import { QUESTIONS_SECTION, ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { ticketsConnected } from "@/core/tickets/shop";
import { BEWERBUNG_MIN_AGE } from "@/features/bewerbungen/constants";
import { REGISTRIERUNG_MIN_AGE } from "@/features/registrierungen/constants";
import { ClassicPage, PageHead } from "@/kit/ClassicPage";
import { SectionStack } from "@/kit/LandingPage";
import { LandingSection } from "@/kit/LandingSection";
import { QuestionFolds } from "@/kit/QuestionFolds";
import { pageMetadata } from "@/shared/utils/metadata";

import { OrganisersSection, PillarsSection, saisonOnRequest, SaisonSection } from "../LeagueSections";

export const metadata = pageMetadata(ROUTES.about, { description: SERVER_COPY.description.about });

const PRIVACY_NOTICE = { href: ROUTES.privacyNotice.path(), label: COPY.page.privacyNotice };
const CONTACT = { href: ROUTES.contact.path(), label: COPY.page.contact };

// Here rather than beside the sections the start page shares, whose module would hand that page the fold's client code.
async function QuestionsSection() {
  const { eyebrow, title, ...asked } = SERVER_COPY.landing.questions;
  const saison = await saisonOnRequest();
  const forfeit = saison === null ? null : { awarded: saison.forfeit_ergebnis, lossPoints: saison.points.loss_points };
  const online = ticketsConnected();
  return (
    <LandingSection
      eyebrow={eyebrow}
      title={title}
      anchor={QUESTIONS_SECTION}>
      <QuestionFolds
        items={[
          { question: asked.playerAge.question, answer: [asked.playerAge.answer(REGISTRIERUNG_MIN_AGE)] },
          { question: asked.joinKader.question, answer: [asked.joinKader.answer] },
          { question: asked.kontaktpersonen.question, answer: [asked.kontaktpersonen.answer(BEWERBUNG_MIN_AGE)] },
          { question: asked.noShow.question, answer: [asked.noShow.answer(forfeit)] },
          { question: asked.schiedsrichter.question, answer: [asked.schiedsrichter.answer(SCHIEDSRICHTER_MIN_AGE)] },
          { question: asked.publishedName.question, answer: [asked.publishedName.answer] },
          { question: asked.media.question, answer: [asked.media.answer] },
          { question: asked.retention.question, answer: asked.retention.answer(PRIVACY_NOTICE) },
          { question: asked.lostAddress.question, answer: asked.lostAddress.answer(CONTACT) },
          { question: asked.costs.question, answer: [asked.costs.answer(KOSTENBEITRAG_EUROS)] },
          { question: asked.insurance.question, answer: [asked.insurance.answer] },
          { question: asked.tickets.question(online), answer: [asked.tickets.answer(online)] },
          { question: asked.months.question, answer: [asked.months.answer] },
          { question: asked.kaderSize.question, answer: [asked.kaderSize.answer] },
        ]}
      />
    </LandingSection>
  );
}

export default function AboutPage() {
  return (
    <ClassicPage width="form">
      <PageHead
        title={COPY.page.about}
        lead={SERVER_COPY.landing.paragraphs}
      />
      <SectionStack>
        <PillarsSection />
        <SaisonSection />
        <OrganisersSection />
        <QuestionsSection />
      </SectionStack>
    </ClassicPage>
  );
}
