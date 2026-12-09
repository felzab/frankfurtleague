import { cache } from "react";

import { boxRulesOf } from "@/core/action";
import { frontend_config } from "@/core/config";
import { PUBLIC_COPY } from "@/core/copy/public";
import { COPY } from "@/core/copy/shared";
import { orMissing } from "@/core/errors";
import { dayOf, formatDate } from "@/core/format";
import { bewerbungenGetForm } from "@/core/generated/client/sdk";
import { ROUTES } from "@/core/routes";
import { runWithIncomingTrace } from "@/core/traceScope";
import { EinwilligungLine } from "@/kit/EinwilligungLine";

import { BewerbungFields } from "./BewerbungFields";
import { endOf } from "./ends";
import { submitBewerbung } from "./submitBewerbung";

import type { FLBewerbungFormResponse, FLBewerbungWindow } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";
import type { MailedState } from "@/kit/MailedPage";

const SUBMIT = COPY.shared.withObject(COPY.shared.bewerbung, "submit");

/** The notice's id, which describes the send: the page holds one form. */
const NOTICE_ID = "bewerbung-notice";

/**
 * `cache`, never `"use cache"`: the metadata and the body read the form once between them, and a stored copy would go on
 * saying a window runs after it shut.
 */
export const readForm = cache(async (saison: string): Promise<FLBewerbungFormResponse | null> =>
  runWithIncomingTrace(() => orMissing(bewerbungenGetForm(saison))),
);

/** The dates a school plans by, worded as the season's own stage line words them. */
function datesOf({ end, registrierung_ends_on: registrierungEndsOn, starts_at: startsAt }: FLBewerbungWindow): Fact[] {
  return [
    { label: COPY.shared.bewerbung, value: COPY.shared.until(dayOf(end)) },
    ...(registrierungEndsOn === null ? [] : [{ label: COPY.page.registrierung, value: COPY.shared.until(dayOf(registrierungEndsOn)) }]),
    { label: COPY.shared.phase.gruppenphase, value: { record: formatDate(new Date(startsAt)) } },
  ];
}

/** `window` is the landing's, which names the dates where it is this season's. */
export function formStateOf(saison: string, form: FLBewerbungFormResponse, window: FLBewerbungWindow | null): MailedState {
  const end = endOf(form.window);
  if (end !== null) return { state: "end", ...end };

  return {
    state: "question",
    title: COPY.page.bewerbung(saison),
    ...(window?.saison_id === saison ? { facts: datesOf(window) } : {}),
    run: submitBewerbung,
    rules: boxRulesOf(submitBewerbung),
    acts: { primary: SUBMIT },
    carry: { saison_id: saison },
    replays: true,
    // Off the request's settings, past the form's read: a prerendered shell would carry the build's, which is none.
    botCheck: { siteKey: frontend_config.TURNSTILE_SITE_KEY },
    boxes: true,
    note: (
      <EinwilligungLine
        id={NOTICE_ID}
        line={PUBLIC_COPY.bewerbung.notice({ href: ROUTES.privacyNotice.path(), label: COPY.page.privacyNotice })}
      />
    ),
    describedBy: NOTICE_ID,
    children: (
      <BewerbungFields
        schulen={form.schulen}
        taken={form.taken}
      />
    ),
  };
}
