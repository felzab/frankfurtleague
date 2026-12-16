import { ROUTES } from "@/core/routes";
import { ArrivedStatusPage } from "@/kit/ArrivedStatusPage";
import { pageMetadata } from "@/shared/utils/metadata";

import { entryEndOf } from "../../ends";

import type { Metadata } from "next";

type Props = PageProps<"/confirm/kontakt/done">;

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return pageMetadata(ROUTES.kontaktConfirmationDone, { title: (await entryEndOf(searchParams)).title });
}

export default async function KontaktConfirmedPage({ searchParams }: Props) {
  return <ArrivedStatusPage {...await entryEndOf(searchParams)} />;
}
