import { notFound } from "next/navigation";

import { ROUTES } from "@/core/routes";
import { MailedPage } from "@/kit/MailedPage";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { readLanding } from "../../landing";
import { formStateOf, readForm } from "./form";

import type { MailedState } from "@/kit/MailedPage";
import type { Metadata } from "next";

type Props = PageProps<"/bewerbung/[saison]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { saison } = await params;
  const row = ROUTES.bewerbung;
  return metadataFor(readForm(saison), () => pageMetadata(row, row.path(saison), { title: row.title(saison) }));
}

async function readState(params: Props["params"]): Promise<MailedState> {
  const { saison } = await params;
  const [form, { bewerbung_window: window }] = await Promise.all([readForm(saison), readLanding()]);
  if (form === null) notFound();
  return formStateOf(saison, form, window);
}

export default function BewerbungPage({ params }: Props) {
  return <MailedPage page={readState(params)} />;
}
