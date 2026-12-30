import "server-only";

import { notFound } from "next/navigation";

import { z } from "zod";

import { COPY } from "@/core/copy/shared";
import { dayIn, dayOf } from "@/core/format";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { linkInvalid } from "@/kit/mailedLinkState";
import { TO_ACCOUNT, TO_HOME } from "@/kit/StatusCard";

import type { Copy } from "@/core/copy";
import type { CalendarDay } from "@/core/format";
import type { EndState, MailedState } from "@/kit/MailedPage";
import type { DoneQuery } from "../ends";

const WORDS = SERVER_COPY.addressChange;

export const LINK_INVALID: EndState = linkInvalid(TO_ACCOUNT);

export const LINK_INVALID_PAGE: MailedState = { state: "end", ...LINK_INVALID };

const ENDS = {
  declined: { tone: "danger", title: WORDS.declined, next: TO_HOME },
  stopped: { tone: "danger", title: WORDS.previous.stopped, next: TO_HOME },
} as const satisfies Readonly<Record<string, EndState>>;

/** Strict, so no address and no token ever stands in the done page's address. */
const Done = z.union([
  z.strictObject({ end: z.enum(["declined", "stopped"]) }),
  z.strictObject({ end: z.literal("waits"), from: z.iso.date() }),
]);

const doneAddress = (done: z.infer<typeof Done>): string => `${ROUTES.addressChangeDone.path()}?${new URLSearchParams(done)}`;

export const DECLINED_AT = doneAddress({ end: "declined" });

export const confirmedAt = (effectiveFrom: string): string => doneAddress({ end: "waits", from: dayIn(new Date(effectiveFrom)) });

export const STOPPED_AT = doneAddress({ end: "stopped" });

export async function endOfDone(query: DoneQuery): Promise<EndState> {
  const read = Done.safeParse(await query);
  if (!read.success) notFound();
  const done = read.data;
  // To the start page, since the new mailbox's reader may hold no sign-in yet.
  return done.end === "waits" ? { tone: "info", title: WORDS.new.confirmedFrom(dayOf(done.from)), next: TO_HOME } : ENDS[done.end];
}

const endedOn = (tone: "info" | "danger", title: Copy, day: CalendarDay): MailedState => ({
  state: "end",
  tone,
  title: COPY.shared.end.doneOn(title, day),
  next: TO_HOME,
});

export const confirmedOn = (day: CalendarDay) => endedOn("info", WORDS.new.confirmed, day);
export const declinedOn = (day: CalendarDay) => endedOn("danger", WORDS.declined, day);
export const stoppedOn = (day: CalendarDay) => endedOn("danger", WORDS.previous.stopped, day);

export const confirmedAgain = (effectiveFrom: string): MailedState => ({
  state: "end",
  tone: "info",
  title: WORDS.new.confirmedFrom(dayIn(new Date(effectiveFrom))),
  next: TO_HOME,
});
