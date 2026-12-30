import { connection } from "next/server";

import { COPY } from "@/core/copy/shared";
import { dayOf } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { MailedPage } from "@/kit/MailedPage";
import { TO_HOME } from "@/kit/StatusCard";
import { pageMetadata } from "@/shared/utils/metadata";
import { metadataFor } from "@/shared/utils/notFoundMetadata";

import { readLanding } from "../landing";
import { formStateOf, readForm } from "./[saison]/form";

import type { FLLandingResponse } from "@/core/generated/client/types";
import type { MailedState } from "@/kit/MailedPage";
import type { Metadata } from "next";

const WORDS = SERVER_COPY.bewerbung.end;

/** The landing's read, on a request, so the build reaches no backend. */
async function readOnRequest(): Promise<FLLandingResponse> {
  await connection();
  return readLanding();
}

export async function generateMetadata(): Promise<Metadata> {
  const row = ROUTES.bewerbungRoot;
  return metadataFor(readOnRequest(), ({ bewerbung_window: window }) =>
    pageMetadata(row, { title: window === null ? COPY.shared.bewerbung : row.title(window.saison_id) }),
  );
}

async function readState(): Promise<MailedState> {
  const { bewerbung_window: window, bewerbung_opens_on: opensOn } = await readOnRequest();
  // The season's own read judges its window, so a window the cached landing still names as running reads as it stands.
  const form = window === null ? null : await readForm(window.saison_id);
  if (window !== null && form !== null) return formStateOf(window.saison_id, form, window);
  return { state: "end", tone: "info", title: opensOn === null ? WORDS.closed : WORDS.opensOn(dayOf(opensOn)), next: TO_HOME };
}

export default async function BewerbungRootPage() {
  return <MailedPage {...await readState()} />;
}
