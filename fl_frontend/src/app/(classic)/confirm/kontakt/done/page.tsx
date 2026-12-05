import { ROUTES } from "@/core/routes";
import { ClassicStatusPage } from "@/kit/StatusCard";
import { pageMetadata } from "@/shared/utils/metadata";

import { entryEndOf } from "../../ends";

import type { Metadata } from "next";

type Props = PageProps<"/confirm/kontakt/done">;

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return pageMetadata(ROUTES.kontaktConfirmationDone, { title: (await entryEndOf(searchParams)).title });
}

export default async function KontaktConfirmedPage({ searchParams }: Props) {
  return <ClassicStatusPage {...await entryEndOf(searchParams)} />;
}
