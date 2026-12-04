import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { ClassicStatusPage, TO_HOME } from "@/kit/StatusCard";
import { pageMetadata } from "@/shared/utils/metadata";

// Titled by the card it draws, so the tab names the end the page shows rather than the form that led there.
export const metadata = pageMetadata(ROUTES.registrierungDone, { title: SERVER_COPY.registrierung.end.submitted });

/** Reads nothing, so a reload shows the submitted card again rather than the forgotten link's. */
export default function RegistrierungDonePage() {
  return (
    <ClassicStatusPage
      tone="info"
      title={SERVER_COPY.registrierung.end.submitted}
      next={TO_HOME}
    />
  );
}
