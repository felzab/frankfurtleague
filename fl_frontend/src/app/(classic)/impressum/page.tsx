import { KONTAKT_LINK, SOURCE_URL, VORSTAND } from "@/core/brand";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { ClassicPage, PageHead } from "@/kit/ClassicPage";
import { Prose } from "@/kit/Prose";
import { pageMetadata } from "@/shared/utils/metadata";

const words = SERVER_COPY.legal.legalNotice;

export const metadata = pageMetadata(ROUTES.legalNotice, { description: SERVER_COPY.description.legalNotice });

/** The Impressum § 5 DDG requires, five short sections that need no contents list. */
export default function LegalNoticePage() {
  const { provider, representation, contact, register, licence } = words;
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
              { kind: "paragraph", text: [contact.lead, KONTAKT_LINK] },
              { kind: "paragraph", text: [contact.dsa] },
            ],
          },
          { heading: register.heading, blocks: [{ kind: "paragraph", text: [register.entry] }] },
          { heading: licence.heading, blocks: [{ kind: "paragraph", text: [licence.lead, { href: SOURCE_URL, label: licence.link }] }] },
        ]}
      />
    </ClassicPage>
  );
}
