import "server-only";

import { notFound } from "next/navigation";

import { z } from "zod";

import { COPY } from "@/core/copy/shared";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { linkInvalid } from "@/kit/mailedLinkState";
import { TO_HOME } from "@/kit/StatusCard";

import type { EndState, MailedState } from "@/kit/MailedPage";

const WORDS = SERVER_COPY.entryConfirmation;

export const TO_SIGN_IN = { label: COPY.shared.verb.signIn, href: ROUTES.signIn.path() };

/** A contact person's or a referee's dead link: one who confirmed by it signs in, and nobody else can renew it but the league. */
export const LINK_INVALID: EndState = linkInvalid(TO_SIGN_IN, WORDS.linkInvalid);

export const LINK_INVALID_PAGE: MailedState = { state: "end", ...LINK_INVALID };

/** A pupil's dead link, an admitted pupil's among them, whose registration the admission deleted. */
export const REGISTRIERUNG_LINK_INVALID: EndState = linkInvalid(TO_SIGN_IN, SERVER_COPY.registrierungConfirmation.linkInvalid);

export const END = {
  confirmed: { tone: "success", title: WORDS.confirmed, next: TO_SIGN_IN },
  objected: { tone: "danger", title: COPY.shared.state.objected, next: TO_HOME },
} as const satisfies Readonly<Record<string, EndState>>;

/** The start page rather than the sign-in: until the team admits them, a pupil's account holds nothing to do. */
export const REGISTRIERUNG_CONFIRMED = {
  tone: "success",
  title: SERVER_COPY.registrierungConfirmation.confirmed,
  sentence: SERVER_COPY.registrierungConfirmation.teamDecides,
  next: TO_HOME,
} as const satisfies EndState;

export type EntryAnswer = keyof typeof END;

export type DoneQuery = Promise<Readonly<Record<string, string | string[] | undefined>>>;

/** `kept` is a confirmation that met one already standing, another tab or device having confirmed first with its own choices. */
export type DoneEnd = EntryAnswer | "kept";

const DONE_ENDS = {
  ...END,
  kept: { ...END.confirmed, sentence: WORDS.choicesKept },
} as const satisfies Readonly<Record<DoneEnd, EndState>>;

/** A confirmation's done address carries no query. */
const EntryDone = z.strictObject({ end: z.enum(["objected", "kept"]).optional() });

export const entryDoneAt = (done: string, end: DoneEnd): string => (end === "confirmed" ? done : `${done}?end=${end}`);

export async function entryEndOf(query: DoneQuery): Promise<EndState> {
  const read = EntryDone.safeParse(await query);
  if (!read.success) notFound();
  return DONE_ENDS[read.data.end ?? "confirmed"];
}

/** A pupil's link takes no objection. */
export type RegistrierungEnd = Exclude<DoneEnd, "objected">;

const REGISTRIERUNG_ENDS = {
  confirmed: REGISTRIERUNG_CONFIRMED,
  kept: { ...REGISTRIERUNG_CONFIRMED, sentence: WORDS.choicesKept },
} as const satisfies Readonly<Record<RegistrierungEnd, EndState>>;

const RegistrierungDone = z.strictObject({ end: z.literal("kept").optional() });

export async function registrierungEndOf(query: DoneQuery): Promise<EndState> {
  const read = RegistrierungDone.safeParse(await query);
  if (!read.success) notFound();
  return REGISTRIERUNG_ENDS[read.data.end ?? "confirmed"];
}
