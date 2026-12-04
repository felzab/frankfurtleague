import { cache } from "react";

import { boxRulesOf } from "@/core/action";
import { KONTAKT_EMAIL, KONTAKT_MAILTO } from "@/core/brand";
import { frontend_config } from "@/core/config";
import { PUBLIC_COPY } from "@/core/copy/public";
import { COPY } from "@/core/copy/shared";
import { mailedLinkToken } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { runWithIncomingTrace } from "@/core/traceScope";
import { orderStufen } from "@/features/spieler/spielerName";
import { EinwilligungLine } from "@/kit/EinwilligungLine";
import { mailedMetadata } from "@/kit/mailedMetadata";
import { MailedPage } from "@/kit/MailedPage";

import { LINK_INVALID_PAGE } from "../confirm/ends";
import { endOf, readInvitation } from "./invitation";
import { RegistrierungFields } from "./RegistrierungFields";
import { submitRegistrierung } from "./submitRegistrierung";

import type { EinwilligungLine as Line } from "@/core/einwilligungWordings";
import type { MailedState } from "@/kit/MailedPage";
import type { Metadata } from "next";

export async function generateMetadata(): Promise<Metadata> {
  return mailedMetadata(ROUTES.registrierung, readState());
}

const WORDS = SERVER_COPY.registrierung;

const SUBMIT = COPY.shared.withObject(COPY.page.registrierung, "submit");

/** The notice's id, which describes the send: the page holds one form. */
const NOTICE_ID = "registrierung-notice";

const LINES: { objection: Line; notice: Line } = {
  objection: WORDS.objection({ href: KONTAKT_MAILTO, label: KONTAKT_EMAIL }),
  notice: PUBLIC_COPY.registrierung.notice({ href: ROUTES.privacyNotice.path(), label: COPY.page.privacyNotice }),
};

/** A team's link is opened by every pupil of the class, so the page has no state of having been answered. */
export default function RegistrierungPage() {
  return <MailedPage page={readState()} />;
}

const readState = cache(async (): Promise<MailedState> => {
  const token = await mailedLinkToken();
  if (token === null) return LINK_INVALID_PAGE;

  const view = await runWithIncomingTrace(() => readInvitation(token));
  if (view === null) return LINK_INVALID_PAGE;

  const end = endOf(view);
  if (end !== null) return { state: "end", ...end };

  return {
    state: "question",
    title: COPY.page.registrierung,
    facts: [
      { label: COPY.shared.facts.team, value: { record: view.team } },
      { label: COPY.shared.facts.school, value: { record: view.schule } },
      { label: COPY.shared.saison, value: { record: view.saison_id } },
    ],
    // Said before anything is typed: the season has begun, so the entry stands outside the squad's cap.
    ...(view.nachnominierung ? { sentence: WORDS.nominee } : {}),
    run: submitRegistrierung,
    rules: boxRulesOf(submitRegistrierung),
    acts: { primary: SUBMIT },
    carry: { token },
    replays: true,
    // Off the request's settings, past the read above: a prerendered shell would carry the build's, which is none.
    botCheck: { siteKey: frontend_config.TURNSTILE_SITE_KEY },
    boxes: true,
    note: (
      <EinwilligungLine
        id={NOTICE_ID}
        line={LINES.notice}
      />
    ),
    describedBy: NOTICE_ID,
    children: (
      <RegistrierungFields
        stufen={orderStufen(view.allowed_stufen)}
        objection={LINES.objection}
      />
    ),
  };
});
