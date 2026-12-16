import { ROUTES } from "@/core/routes";
import { ArrivedStatusPage } from "@/kit/ArrivedStatusPage";
import { pageMetadata } from "@/shared/utils/metadata";

import { endOfDone } from "../ends";

import type { Metadata } from "next";

type Props = PageProps<"/confirm/address/done">;

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return pageMetadata(ROUTES.addressChangeDone, { title: (await endOfDone(searchParams)).title });
}

export default async function AddressChangeDonePage({ searchParams }: Props) {
  return <ArrivedStatusPage {...await endOfDone(searchParams)} />;
}
