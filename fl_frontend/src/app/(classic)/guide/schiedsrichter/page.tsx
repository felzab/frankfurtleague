import { CONFIRMATION_DEADLINE_DAYS, SCHIEDSRICHTER_MIN_AGE } from "@/core/bounds";
import { KONTAKT_LINK } from "@/core/brand";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { PrintButton } from "@/kit/PrintButton";
import { ReadingPage } from "@/kit/Prose";
import { pageMetadata } from "@/shared/utils/metadata";

import { list, overviewSection, paragraph, questionsSection, signInSection, steps } from "../blocks";

const { spieler, schiedsrichter } = SERVER_COPY.guide;
const { lead, overview, start, signedIn, einsatz, match, bericht, payment, trouble, name, questions } = schiedsrichter;

const ENTRIES = { href: ROUTES.accountEntries.path(), label: ROUTES.accountEntries.title };

export const metadata = pageMetadata(ROUTES.guideSchiedsrichter);

export default function SchiedsrichterGuidePage() {
  return (
    <ReadingPage
      title={ROUTES.guideSchiedsrichter.title}
      lead={[lead]}
      act={<PrintButton />}
      sections={[
        overviewSection(overview),
        {
          heading: start.heading,
          blocks: [steps(start.confirm(CONFIRMATION_DEADLINE_DAYS), start.fill, start.schein), list(start.facts(SCHIEDSRICHTER_MIN_AGE))],
        },
        signInSection("schiedsrichter", paragraph(signedIn)),
        { heading: einsatz.heading, blocks: [steps(einsatz.ask, einsatz.answer), list(einsatz.facts)] },
        {
          heading: match.heading,
          blocks: [
            paragraph(...match.rules({ href: ROUTES.spielordnung.path(), label: ROUTES.spielordnung.title })),
            list(match.facts),
            paragraph(match.note),
            paragraph(match.lineups),
          ],
        },
        { heading: bericht.heading, blocks: [steps(bericht.open, bericht.goals, bericht.cards, bericht.save), list(bericht.facts)] },
        { heading: payment.heading, blocks: [paragraph(...payment.where(ENTRIES))] },
        { heading: trouble.heading, blocks: [paragraph(...trouble.text(KONTAKT_LINK)), paragraph(trouble.incidents)] },
        // The choice is the pupil's own guide's, word for word.
        { heading: name.heading, blocks: [paragraph(name.shown), paragraph(...spieler.name.apart(ENTRIES))] },
        questionsSection(
          ...[questions.noMail, questions.noCode, questions.noSpiele].map(({ question, answer }) => ({ question, answer: [answer] })),
          {
            question: questions.stop.question,
            answer: questions.stop.answer({ href: ROUTES.accountSignIn.path(), label: ROUTES.accountSignIn.title }),
          },
        ),
      ]}
    />
  );
}
