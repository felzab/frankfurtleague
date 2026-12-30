import { CONFIRMATION_DEADLINE_DAYS } from "@/core/bounds";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { REGISTRIERUNG_MIN_AGE } from "@/features/registrierungen/constants";
import { PrintButton } from "@/kit/PrintButton";
import { ReadingPage } from "@/kit/Prose";
import { pageMetadata } from "@/shared/utils/metadata";

import { list, paragraph, questionsSection, signInSection, steps } from "../blocks";

const { lead, join, overview, name, questions } = SERVER_COPY.guide.spieler;

export const metadata = pageMetadata(ROUTES.guideSpieler);

export default function SpielerGuidePage() {
  return (
    <ReadingPage
      title={ROUTES.guideSpieler.title}
      lead={[lead]}
      act={<PrintButton />}
      boxed
      sections={[
        {
          heading: join.heading,
          blocks: [
            steps(join.open, join.fill, join.confirm(CONFIRMATION_DEADLINE_DAYS), join.choose, join.wait),
            list(join.facts(REGISTRIERUNG_MIN_AGE)),
          ],
        },
        signInSection("spieler"),
        { heading: overview.heading, blocks: [paragraph(overview.text), paragraph(overview.calendar), paragraph(overview.wrong)] },
        {
          heading: name.heading,
          blocks: [
            paragraph(name.shown),
            paragraph(...name.apart({ href: ROUTES.accountEntries.path(), label: ROUTES.accountEntries.title })),
            paragraph(name.photo),
            paragraph(...name.team({ href: ROUTES.privacyNotice.path(), label: ROUTES.privacyNotice.title })),
          ],
        },
        questionsSection(
          ...[questions.noMail, questions.noCode, questions.link].map(({ question, answer }) => ({ question, answer: [answer] })),
          {
            question: questions.leave.question,
            answer: questions.leave.answer({ href: ROUTES.accountSignIn.path(), label: ROUTES.accountSignIn.title }),
          },
        ),
      ]}
    />
  );
}
