import { pageMetadata } from "@/shared/utils/metadata";

import type { RouteEntry } from "@/core/routes";
import type { Metadata } from "next";
import type { MailedState } from "./MailedPage";

/**
 * A mailed page's metadata, titled by its state's own heading, so the tab never asks a question the page has closed;
 * apart from `mailedLinkState`, since the share image carries its alt from the server catalogue.
 */
export async function mailedMetadata(row: RouteEntry & { readonly path: () => `/${string}` }, state: Promise<MailedState>): Promise<Metadata> {
  return pageMetadata(row, { title: (await state).title });
}
