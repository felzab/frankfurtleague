import { VORSTAND, VORSTAND_EMAIL } from "@/core/brand";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { ClassicPage, PageHead } from "@/kit/ClassicPage";
import { Prose } from "@/kit/Prose";
import { pageMetadata } from "@/shared/utils/metadata";

const words = SERVER_COPY.legal.legalNotice;

export const metadata = pageMetadata(ROUTES.legalNotice, { description: SERVER_COPY.description.legalNotice });

/** The Impressum § 18 MStV and § 5 DDG require, four short sections that need no contents list. */
export default function LegalNoticePage() {
  const { provider, representation, contact, register } = words;
  return (
    <ClassicPage width="form">
      <PageHead title={COPY.page.legalNotice} />
      <Prose
        sections={[
          {
            heading: provider.heading,
            blocks: [
              { kind: "paragraph", text: [provider.name] },
              { kind: "paragraph", text: [provider.address] },
            ],
          },
          {
            heading: representation.heading,
            blocks: [
              { kind: "paragraph", text: [representation.rule] },
              { kind: "list", items: VORSTAND.map((member) => [representation.member(member.name, member.amt)]) },
            ],
          },
          {
            heading: contact.heading,
            blocks: [
              { kind: "paragraph", text: [contact.lead, { href: `mailto:${VORSTAND_EMAIL}`, label: { record: VORSTAND_EMAIL } }] },
              { kind: "paragraph", text: [contact.dsa] },
            ],
          },
          { heading: register.heading, blocks: [{ kind: "paragraph", text: [register.entry] }] },
        ]}
      />
    </ClassicPage>
  );
}
