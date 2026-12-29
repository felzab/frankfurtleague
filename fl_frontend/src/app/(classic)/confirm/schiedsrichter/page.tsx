import { cache } from "react";

import { boxRulesOf } from "@/core/action";
import { now } from "@/core/clock";
import { COPY } from "@/core/copy/shared";
import { bornAfter, bornBy } from "@/core/dayArithmetic";
import { SCHIEDSRICHTER_TEXT_VERSIONS, SCHIEDSRICHTER_WORDINGS } from "@/core/einwilligungWordings";
import { dayIn, dayOf } from "@/core/format";
import { schiedsrichterGetConfirmationView } from "@/core/generated/client/sdk";
import { mailedLinkToken } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { runWithIncomingTrace } from "@/core/traceScope";
import { linkMissing } from "@/kit/mailedLinkState";
import { mailedMetadata } from "@/kit/mailedMetadata";
import { MailedPage } from "@/kit/MailedPage";
import { TO_HOME } from "@/kit/StatusCard";

import { ConfirmationFields } from "../ConfirmationFields";
import { END, LINK_INVALID_PAGE } from "../ends";
import { alreadyDone, linkViewOf } from "../linkView";
import { answerSchiedsrichter } from "./answerSchiedsrichter";

import type { MailedState } from "@/kit/MailedPage";
import type { Metadata } from "next";

export async function generateMetadata(): Promise<Metadata> {
  return mailedMetadata(ROUTES.schiedsrichterConfirmation, readState());
}

const WORDS = SERVER_COPY.schiedsrichterConfirmation;

export default function SchiedsrichterConfirmationPage() {
  return <MailedPage page={readState()} />;
}

const readState = cache(async (): Promise<MailedState> => {
  const token = await mailedLinkToken();
  if (token === null) return linkMissing(TO_HOME);

  const view = await runWithIncomingTrace(() => linkViewOf(schiedsrichterGetConfirmationView({ token })));
  if (view === null) return LINK_INVALID_PAGE;

  switch (view.state) {
    // The entry goes when its link lapses, so an expired one stands only until the hourly pass next erases.
    case "expired":
      return LINK_INVALID_PAGE;
    case "confirmed":
      return alreadyDone(view.answered_at, "confirmed", END.confirmed);
    case "valid": {
      // Berlin's day, which the backend judges the age on.
      const today = dayIn(now());
      return {
        state: "question",
        title: COPY.page.entryConfirmation,
        // No facts rows: the only record the link's view names is the club that entered the referee, null for the league's
        // entry, which the opening names; the deadline stands last.
        sentence: view.team === null ? WORDS.opening.league : WORDS.opening.team({ record: view.team }),
        more: WORDS.more,
        sentenceAfter: SERVER_COPY.entryConfirmation.deadline(dayOf(view.deadline)),
        run: answerSchiedsrichter,
        rules: boxRulesOf(answerSchiedsrichter),
        acts: {
          primary: COPY.page.entryConfirmation,
          refusal: { verb: "oppose", subject: COPY.shared.entry, consequence: WORDS.objectionEffect },
        },
        // The labels of the wordings the page draws, so a press after a rewording is refused rather than stamped.
        carry: { token, "text_versions.scope": SCHIEDSRICHTER_TEXT_VERSIONS.scope, "text_versions.media": SCHIEDSRICHTER_TEXT_VERSIONS.media },
        children: (
          <ConfirmationFields
            einwilligung={{ name: "scope", wording: SCHIEDSRICHTER_WORDINGS.scope }}
            media={SCHIEDSRICHTER_WORDINGS.media}
            // The range the write judges, as the link's view serves it.
            minimumAge={view.minimum_age}
            earliestBirth={bornAfter(today, view.maximum_age)}
            latestBirth={bornBy(today, view.minimum_age)}
            schiedsrichter={{ label: WORDS.scheinHeld, line: WORDS.scheinShow }}
          />
        ),
      };
    }
  }
});
