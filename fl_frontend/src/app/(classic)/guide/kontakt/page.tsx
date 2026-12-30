import { CONFIRMATION_DEADLINE_DAYS } from "@/core/bounds";
import { KONTAKT_LINK } from "@/core/brand";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { REGISTRIERUNG_MIN_AGE } from "@/features/registrierungen/constants";
import { PrintButton } from "@/kit/PrintButton";
import { ReadingPage } from "@/kit/Prose";
import { Table } from "@/kit/Table";
import { pageMetadata } from "@/shared/utils/metadata";

import { list, paragraph, questionsSection, signInSection, steps } from "../blocks";

const { lead, overview, signedIn, kader, dates, aufstellung, trouble, questions } = SERVER_COPY.guide.kontakt;

export const metadata = pageMetadata(ROUTES.guideKontakt);

export default function KontaktGuidePage() {
  return (
    <ReadingPage
      title={ROUTES.guideKontakt.title}
      lead={[lead]}
      act={<PrintButton />}
      sections={[
        {
          heading: overview.heading,
          blocks: [
            {
              kind: "placed",
              part: (
                <Table
                  label={overview.heading}
                  nameLabel={overview.when}
                  columns={[{ key: "what", label: overview.what }]}
                  rows={overview.rows.map(({ when, what }) => ({ id: when, name: when, cells: { what } }))}
                  // Its rows are fixed, so this state never shows; every table names one.
                  empty={{ kind: "none", plural: overview.what }}
                  prose
                />
              ),
            },
            paragraph(overview.signatories),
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
        { heading: trouble.heading, blocks: [paragraph(...trouble.text(KONTAKT_LINK)), paragraph(trouble.forfeit)] },
        questionsSection(
          ...[questions.noCode, questions.full, questions.noMail, questions.undo].map(({ question, answer }) => ({
            question,
            answer: [answer],
          })),
        ),
      ]}
    />
  );
}
