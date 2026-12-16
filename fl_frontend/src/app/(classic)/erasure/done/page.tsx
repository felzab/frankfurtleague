import { ACCOUNT_COPY } from "@/core/copy/account";
import { ROUTES } from "@/core/routes";
import { ArrivedStatusPage } from "@/kit/ArrivedStatusPage";
import { TO_HOME } from "@/kit/StatusCard";
import { pageMetadata } from "@/shared/utils/metadata";

// Titled by the card it draws, so the tab names the end the page shows rather than the act that led there.
export const metadata = pageMetadata(ROUTES.accountErased, { title: ACCOUNT_COPY.erasure.done });

/** Reads nothing, since the account and its session are gone by the time the deletion leads here. */
export default function AccountErasedPage() {
  return (
    <ArrivedStatusPage
      tone="success"
      title={ACCOUNT_COPY.erasure.done}
      next={TO_HOME}
      // What outlives the deletion is the notice's to list.
      quiet={{ label: ROUTES.privacyNotice.title, href: ROUTES.privacyNotice.path() }}
    />
  );
}
