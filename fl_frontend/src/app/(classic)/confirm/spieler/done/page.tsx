import { ROUTES } from "@/core/routes";
import { ClassicPage, ClassicTitle } from "@/kit/ClassicPage";
import { FocusOnArrival } from "@/kit/FocusOnArrival";
import { StatusCardBody } from "@/kit/StatusCard";
import { pageMetadata } from "@/shared/utils/metadata";

import { REGISTRIERUNG_CONFIRMED, registrierungEndOf } from "../../ends";

type Props = PageProps<"/confirm/spieler/done">;

export const metadata = pageMetadata(ROUTES.registrierungConfirmationDone, { title: REGISTRIERUNG_CONFIRMED.title });

export default async function RegistrierungConfirmedPage({ searchParams }: Props) {
  const { title, ...card } = await registrierungEndOf(searchParams);
  return (
    // Inside the page: an element around it would stand above its fade, which React then never starts.
    <ClassicPage width="card">
      <FocusOnArrival>
        <StatusCardBody
          {...card}
          title={<ClassicTitle text={title} />}
        />
      </FocusOnArrival>
    </ClassicPage>
  );
}
