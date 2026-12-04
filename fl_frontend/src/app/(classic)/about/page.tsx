import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { ClassicPage, PageHead } from "@/kit/ClassicPage";
import { SectionStack } from "@/kit/LandingPage";
import { pageMetadata } from "@/shared/utils/metadata";

import { OrganisersSection, PillarsSection, SeasonSection } from "../LeagueSections";

export const metadata = pageMetadata(ROUTES.about, { description: SERVER_COPY.description.about });

export default function AboutPage() {
  return (
    <ClassicPage width="form">
      <PageHead
        title={COPY.page.about}
        lead={SERVER_COPY.landing.paragraphs}
      />
      <SectionStack>
        <PillarsSection />
        <SeasonSection />
        <OrganisersSection />
      </SectionStack>
    </ClassicPage>
  );
}
