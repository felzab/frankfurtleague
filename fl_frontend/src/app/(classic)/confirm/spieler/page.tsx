import { cache } from "react";

import { boxRulesOf } from "@/core/action";
import { now } from "@/core/clock";
import { COPY } from "@/core/copy/shared";
import { bornAfter, bornBy } from "@/core/dayArithmetic";
import { SPIELER_TEXT_VERSIONS, SPIELER_WORDINGS } from "@/core/einwilligungWordings";
import { dayIn, dayOf } from "@/core/format";
import { registrierungenGetConfirmationView } from "@/core/generated/client/sdk";
import { mailedLinkToken } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { runWithIncomingTrace } from "@/core/traceScope";
import { EinwilligungLine } from "@/kit/EinwilligungLine";
import { linkMissing } from "@/kit/mailedLinkState";
import { mailedMetadata } from "@/kit/mailedMetadata";
import { MailedPage } from "@/kit/MailedPage";
import { TO_HOME } from "@/kit/StatusCard";

import { ConfirmationFields } from "../ConfirmationFields";
import { REGISTRIERUNG_CONFIRMED, REGISTRIERUNG_LINK_INVALID } from "../ends";
import { alreadyDone, linkViewOf } from "../linkView";
import { answerRegistrierung } from "./answerRegistrierung";

import type { FLRegistrierungConfirmationViewValid } from "@/core/generated/client/types";
import type { MailedState } from "@/kit/MailedPage";
import type { Metadata } from "next";

export async function generateMetadata(): Promise<Metadata> {
  return mailedMetadata(ROUTES.registrierungConfirmation, readState());
}

const WORDS = SERVER_COPY.registrierungConfirmation;

/** The note's own id, read with the act's name by a screen reader. */
const REPLACES_ID = "replaces-earlier";

/** A pupil the league already holds meets the same question as a new one, told beside the act that it replaces their earlier answer. */
export default function RegistrierungConfirmationPage() {
  return <MailedPage page={readState()} />;
}

function question(view: FLRegistrierungConfirmationViewValid, token: string): MailedState {
  const until = dayOf(view.deadline);
  // Berlin's day, which the backend judges the age on.
  const today = dayIn(now());
  return {
    state: "question",
    title: COPY.page.registrierungConfirmation,
    facts: [
      { label: COPY.shared.facts.team, value: { record: view.team } },
      { label: COPY.shared.facts.school, value: { record: view.schule } },
      { label: COPY.shared.saison, value: { record: view.saison_id } },
      // As the public squad would show the row: another person may have filled the form in, and the consent is to these.
      { label: COPY.shared.name, value: { record: view.published_name } },
      ...(view.nummer === null ? [] : [{ label: COPY.kader.nummer, value: { record: view.nummer }, figures: true }]),
      ...(view.position === null ? [] : [{ label: COPY.kader.position, value: { record: view.position } }]),
    ],
    sentence: WORDS.opening({ record: view.team }, view.saison_id),
    more: WORDS.more,
    sentenceAfter: WORDS.deadline(until),
    run: answerRegistrierung,
    rules: boxRulesOf(answerRegistrierung),
    acts: { primary: COPY.page.registrierungConfirmation },
    // The labels of the wordings the page draws, so a press after a rewording is refused rather than stamped.
    carry: { token, "text_versions.scope": SPIELER_TEXT_VERSIONS.scope, "text_versions.media": SPIELER_TEXT_VERSIONS.media },
    ...(view.returning
      ? {
          note: (
            <EinwilligungLine
              id={REPLACES_ID}
              line={[WORDS.replacesEarlier]}
            />
          ),
          describedBy: REPLACES_ID,
        }
      : {}),
    children: (
      <ConfirmationFields
        einwilligung={{ name: "scope", wording: SPIELER_WORDINGS.scope }}
        media={SPIELER_WORDINGS.media}
        // The range the write judges, as the link's view serves it.
        minimumAge={view.minimum_age}
        earliestBirth={bornAfter(today, view.maximum_age)}
        latestBirth={bornBy(today, view.minimum_age)}
      />
    ),
  };
}

const readState = cache(async (): Promise<MailedState> => {
  const token = await mailedLinkToken();
  if (token === null) return linkMissing(TO_HOME);

  const view = await runWithIncomingTrace(() => linkViewOf(registrierungenGetConfirmationView({ token })));
  if (view === null) return { state: "end", ...REGISTRIERUNG_LINK_INVALID };

  switch (view.state) {
    // The view reads a lapsed link and one whose club left the season alike.
    case "expired":
      return { state: "end", ...REGISTRIERUNG_LINK_INVALID };
    case "confirmed":
      return alreadyDone(view.answered_at, "confirmed", REGISTRIERUNG_CONFIRMED);
    case "valid":
      return question(view, token);
  }
});
