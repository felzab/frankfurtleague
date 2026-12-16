import { ROUTES } from "@/core/routes";
import { ArrivedStatusPage } from "@/kit/ArrivedStatusPage";
import { pageMetadata } from "@/shared/utils/metadata";

import { REGISTRIERUNG_CONFIRMED, registrierungEndOf } from "../../ends";

type Props = PageProps<"/confirm/spieler/done">;

export const metadata = pageMetadata(ROUTES.registrierungConfirmationDone, { title: REGISTRIERUNG_CONFIRMED.title });

export default async function RegistrierungConfirmedPage({ searchParams }: Props) {
  return <ArrivedStatusPage {...await registrierungEndOf(searchParams)} />;
}
