import { ROUTES } from "@/core/routes";
import { ClassicPage, ClassicTitle } from "@/kit/ClassicPage";
import { FocusOnArrival } from "@/kit/FocusOnArrival";
import { StatusCardBody } from "@/kit/StatusCard";
import { pageMetadata } from "@/shared/utils/metadata";

import { entryEndOf } from "../../ends";

import type { Metadata } from "next";

type Props = PageProps<"/confirm/schiedsrichter/done">;

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return pageMetadata(ROUTES.schiedsrichterConfirmationDone, { title: (await entryEndOf(searchParams)).title });
}

export default async function SchiedsrichterConfirmedPage({ searchParams }: Props) {
  const { title, ...card } = await entryEndOf(searchParams);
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
