import { notFound, redirect } from "next/navigation";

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
  // A passed-on link of another year opens the form that is open, rather than saying the window is closed while one runs.
  if (form.window?.state !== "running" && window !== null && window.saison_id !== saison) redirect(ROUTES.bewerbungRoot.path());
  return formStateOf(saison, form, window);
}

export default async function BewerbungPage({ params }: Props) {
  return <MailedPage {...await readState(params)} />;
}
