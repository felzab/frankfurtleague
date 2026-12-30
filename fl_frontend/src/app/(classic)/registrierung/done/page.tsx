import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { ArrivedStatusPage } from "@/kit/ArrivedStatusPage";
import { TO_HOME } from "@/kit/StatusCard";
import { pageMetadata } from "@/shared/utils/metadata";

// Titled by the card it draws, so the tab names the end the page shows rather than the form that led there.
export const metadata = pageMetadata(ROUTES.registrierungDone, { title: SERVER_COPY.registrierung.end.submitted });

export default function RegistrierungDonePage() {
  return (
    <ArrivedStatusPage
      tone="info"
      title={SERVER_COPY.registrierung.end.submitted}
      sentence={SERVER_COPY.registrierung.end.nothingArrived}
      next={TO_HOME}
    />
  );
}
