import { CONFIRMATION_DEADLINE_DAYS } from "@/core/bounds";
import { KONTAKT_LINK } from "@/core/brand";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { BEWERBUNG_MIN_AGE } from "@/features/bewerbungen/constants";
import { REGISTRIERUNG_MIN_AGE } from "@/features/registrierungen/constants";
import { PrintButton } from "@/kit/PrintButton";
import { ReadingPage } from "@/kit/Prose";
import { pageMetadata } from "@/shared/utils/metadata";

import { list, overviewSection, paragraph, questionsSection, signInSection, steps } from "../blocks";

const { lead, overview, start, signedIn, kader, dates, aufstellung, schiedsrichter, logo, trouble, questions } = SERVER_COPY.guide.kontakt;

export const metadata = pageMetadata(ROUTES.guideKontakt);

export default function KontaktGuidePage() {
  return (
    <ReadingPage
      title={ROUTES.guideKontakt.title}
      lead={[lead]}
      act={<PrintButton />}
      boxed
      sections={[
        overviewSection(overview, paragraph(overview.signatories), paragraph(overview.contract)),
        {
          heading: start.heading,
          blocks: [
            steps(start.open(CONFIRMATION_DEADLINE_DAYS), start.fill),
            paragraph(...start.change(BEWERBUNG_MIN_AGE, { href: ROUTES.accountEntries.path(), label: ROUTES.accountEntries.title })),
          ],
        },
        signInSection("kontakt", paragraph(signedIn)),
        {
          heading: kader.heading,
          blocks: [
            steps(
              kader.pass({ href: ROUTES.guideSpieler.path(), label: ROUTES.guideSpieler.title }),
              kader.confirm(CONFIRMATION_DEADLINE_DAYS),
              kader.admit,
              kader.keep,
            ),
            { kind: "callout", callout: { tone: "warn", ...kader.private } },
            list(kader.facts(REGISTRIERUNG_MIN_AGE)),
          ],
        },
        { heading: dates.heading, blocks: [steps(dates.ask, dates.answer, dates.decides), list(dates.facts)] },
        {
          heading: aufstellung.heading,
          blocks: [steps(aufstellung.open, aufstellung.place, aufstellung.save), list(aufstellung.facts)],
        },
        {
          heading: schiedsrichter.heading,
          blocks: [
            paragraph(schiedsrichter.text),
            paragraph(...schiedsrichter.enter({ href: ROUTES.guideSchiedsrichter.path(), label: ROUTES.guideSchiedsrichter.title })),
          ],
        },
        { heading: logo.heading, blocks: [paragraph(logo.text)] },
        { heading: trouble.heading, blocks: [paragraph(...trouble.text(KONTAKT_LINK)), paragraph(trouble.forfeit)] },
        questionsSection(
          ...[questions.noCode, questions.full, questions.noMail, questions.undo, questions.handOver].map(({ question, answer }) => ({
            question,
            answer: [answer],
          })),
        ),
      ]}
    />
  );
}
