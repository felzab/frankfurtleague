import { INSTAGRAM_HANDLE, INSTAGRAM_URL, KONTAKT_EMAIL, SPONSORING_EMAIL, THREADS_URL, VORSTAND_EMAIL, WEBSITE_EMAIL } from "@/core/brand";
import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { ClassicPage, PageHead } from "@/kit/ClassicPage";
import { LinkRows } from "@/kit/LinkRows";
import { pageMetadata } from "@/shared/utils/metadata";

import type { Copy } from "@/core/copy";

const THREADS_HANDLE = INSTAGRAM_HANDLE;

export const metadata = pageMetadata(ROUTES.contact, { description: SERVER_COPY.description.contact });

const words = SERVER_COPY.contact;

const mailRow = (label: Copy, address: string) => ({
  glyph: "email" as const,
  label,
  value: { record: address },
  href: `mailto:${address}` as const,
});

export default function KontaktPage() {
  return (
    <ClassicPage width="form">
      <PageHead title={COPY.page.contact} />
      <LinkRows
        rows={[
          mailRow(words.general, KONTAKT_EMAIL),
          mailRow(words.board, VORSTAND_EMAIL),
          mailRow(words.sponsoring, SPONSORING_EMAIL),
          mailRow(words.website, WEBSITE_EMAIL),
          { glyph: "instagram", label: COPY.template.instagram, value: { record: INSTAGRAM_HANDLE }, href: INSTAGRAM_URL },
          { glyph: "threads", label: COPY.template.threads, value: { record: THREADS_HANDLE }, href: THREADS_URL },
        ]}
      />
    </ClassicPage>
  );
}
