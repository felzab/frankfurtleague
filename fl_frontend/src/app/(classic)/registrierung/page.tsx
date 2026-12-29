import { cache } from "react";

import { boxRulesOf } from "@/core/action";
import { frontend_config } from "@/core/config";
import { PUBLIC_COPY } from "@/core/copy/public";
import { COPY } from "@/core/copy/shared";
import { dayOf } from "@/core/format";
import { ROUTES, TOKEN_PARAMETER } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { runWithIncomingTrace } from "@/core/traceScope";
import { orderStufen } from "@/features/spieler/spielerName";
import { EinwilligungLine } from "@/kit/EinwilligungLine";
import { mailedMetadata } from "@/kit/mailedMetadata";
import { MailedPage } from "@/kit/MailedPage";
import { TO_HOME } from "@/kit/StatusCard";

import { endOf, readInvitation, TEAM_LINK_INVALID } from "./invitation";
import { RegistrierungFields } from "./RegistrierungFields";
import { submitRegistrierung } from "./submitRegistrierung";

import type { MailedState } from "@/kit/MailedPage";
import type { Metadata } from "next";

type Props = PageProps<"/registrierung">;

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return mailedMetadata(ROUTES.registrierung, readState(tokenOf(await searchParams)));
}

const WORDS = SERVER_COPY.registrierung;

const SUBMIT = COPY.shared.withObject(COPY.page.registrierung, "submit");

/** The notice's id, which describes the send: the page holds one form. */
const NOTICE_ID = "registrierung-notice";

const NOTICE = PUBLIC_COPY.registrierung.notice({ href: ROUTES.privacyNotice.path(), label: COPY.page.privacyNotice });

/** A team's link is opened by every pupil of the class, so the page has no state of having been answered. */
export default function RegistrierungPage({ searchParams }: Props) {
  return <MailedPage page={searchParams.then((query) => readState(tokenOf(query)))} />;
}

/** A repeated or an empty parameter is no link. */
function tokenOf({ [TOKEN_PARAMETER]: token }: Awaited<Props["searchParams"]>): string | null {
  return typeof token === "string" && token !== "" ? token : null;
}

const readState = cache(async (token: string | null): Promise<MailedState> => {
  if (token === null) return { state: "end", tone: "info", title: WORDS.end.linkMissing, next: TO_HOME };

  const view = await runWithIncomingTrace(() => readInvitation(token));
  if (view === null) return { state: "end", ...TEAM_LINK_INVALID };

  const end = endOf(view);
  if (end !== null) return { state: "end", ...end };

  return {
    state: "question",
    title: COPY.page.registrierung,
    facts: [
      { label: COPY.shared.facts.team, value: { record: view.team } },
      { label: COPY.shared.facts.school, value: { record: view.schule } },
      { label: COPY.shared.saison, value: { record: view.saison_id } },
      ...(view.nachnominierung || view.registrierung_ends_on === null
        ? []
        : [{ label: COPY.page.registrierung, value: COPY.shared.until(dayOf(view.registrierung_ends_on)) }]),
    ],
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
        line={NOTICE}
      />
    ),
    describedBy: NOTICE_ID,
    children: <RegistrierungFields stufen={orderStufen(view.allowed_stufen)} />,
  };
});
