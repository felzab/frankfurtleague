import { BAN_DURATION_SAISONS } from "@/core/bounds";
import { COPY } from "@/core/copy/shared";
import { TERMS_AS_OF } from "@/core/league";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { ClassicPage, PageHead } from "@/kit/ClassicPage";
import { Prose } from "@/kit/Prose";
import { pageMetadata } from "@/shared/utils/metadata";

const { asOf, terms } = SERVER_COPY.legal;

export const metadata = pageMetadata(ROUTES.terms, { description: SERVER_COPY.description.terms });

/** The terms an upload accepts, a person's own photo and a club's logo alike. */
export default function TermsPage() {
  const { scope, forbidden, licence, consequences } = terms;
  return (
    <ClassicPage width="form">
      <PageHead
        title={COPY.page.terms}
        date={asOf(TERMS_AS_OF)}
      />
      <Prose
        sections={[
          {
            heading: scope.heading,
            blocks: [
              { kind: "paragraph", text: [scope.photo] },
              { kind: "paragraph", text: [scope.logo] },
            ],
          },
          {
            heading: forbidden.heading,
            blocks: [
              { kind: "paragraph", text: [forbidden.lead] },
              { kind: "list", items: forbidden.items.map((item) => [item]) },
            ],
          },
          { heading: licence.heading, blocks: [{ kind: "paragraph", text: [licence.text] }] },
          { heading: consequences.heading, blocks: [{ kind: "paragraph", text: [consequences.text(BAN_DURATION_SAISONS)] }] },
        ]}
      />
    </ClassicPage>
  );
}
