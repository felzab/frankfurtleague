import { cache } from "react";

import { boxRulesOf } from "@/core/action";
import { now } from "@/core/clock";
import { COPY } from "@/core/copy/shared";
import { bornAfter, bornBy } from "@/core/dayArithmetic";
import { SEAT_TEXT_VERSIONS, SEAT_WORDINGS } from "@/core/einwilligungWordings";
import { dayIn, dayOf } from "@/core/format";
import { bewerbungenGetConfirmationView } from "@/core/generated/client/sdk";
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
import { answerKontakt, objectKontakt } from "./answerKontakt";

import type { Copy } from "@/core/copy";
import type { CalendarDay } from "@/core/format";
import type { FLBewerbungEinwilligungViewSaisonPast, FLBewerbungEinwilligungViewValid } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";
import type { MailedState } from "@/kit/MailedPage";
import type { Metadata } from "next";

export async function generateMetadata(): Promise<Metadata> {
  return mailedMetadata(ROUTES.kontaktConfirmation, readState());
}

const WORDS = SERVER_COPY.kontaktConfirmation;

export default function KontaktConfirmationPage() {
  return <MailedPage page={readState()} />;
}

type SeatView = FLBewerbungEinwilligungViewValid | FLBewerbungEinwilligungViewSaisonPast;

const seatsOf = ({ seat, also_seat: also }: SeatView) => (also === null ? [seat] : [seat, also]);

/** A season row's team is named by the league, but an application's school is left out, since anyone sending the form types it. */
const standsFor = (view: SeatView): Fact[] => [
  ...(view.record === "saison" ? [{ label: COPY.shared.facts.team, value: { record: view.schule } }] : []),
  { label: COPY.shared.saison, value: { record: view.saison_id } },
  { label: SERVER_COPY.mail.bewerbung.registeredAs, value: COPY.team.seatsHeld(seatsOf(view)) },
];

const objection = (consequence: Copy) => ({ verb: "oppose", subject: COPY.shared.entry, consequence }) as const;

/** A season row whose season ended or whose club left takes no confirmation, so the page offers the objection alone. */
function closedRow(view: FLBewerbungEinwilligungViewSaisonPast, token: string): MailedState {
  const team = { record: view.schule };
  return {
    state: "question",
    title: WORDS.ownEntry,
    facts: standsFor(view),
    sentence: SERVER_COPY.paragraph(
      WORDS.opening.saisonRow(team, view.saison_id, COPY.team.seatsHeld(seatsOf(view)), { record: view.name }),
      view.row === "exited" ? WORDS.teamDeparted(team) : SERVER_COPY.refusalLine.saison_past,
    ),
    more: WORDS.more,
    run: objectKontakt,
    rules: boxRulesOf(objectKontakt),
    acts: { refusal: objection(WORDS.objectionEffect.saisonRow) },
    carry: { token },
  };
}

function question(view: FLBewerbungEinwilligungViewValid, token: string, until: CalendarDay): MailedState {
  const team = { record: view.schule };
  const onSaisonRow = view.record === "saison";
  const seats = COPY.team.seatsHeld(seatsOf(view));
  const holder = { record: view.name };
  // Berlin's day, which the backend judges the age on.
  const today = dayIn(now());
  return {
    state: "question",
    title: COPY.page.entryConfirmation,
    facts: standsFor(view),
    sentence: SERVER_COPY.paragraph(
      onSaisonRow ? WORDS.opening.saisonRow(team, view.saison_id, seats, holder) : WORDS.opening.named(view.saison_id, seats, holder),
      WORDS.duty(seatsOf(view)),
    ),
    more: WORDS.more,
    // Last, as on every confirmation: the day the answer waits for, a Trainer's entry going alone in an application too.
    sentenceAfter:
      onSaisonRow || seatsOf(view).every((seat) => seat === "trainer")
        ? SERVER_COPY.entryConfirmation.deadline(until)
        : WORDS.bewerbungDeadline(until),
    run: answerKontakt,
    rules: boxRulesOf(answerKontakt),
    acts: {
      primary: COPY.page.entryConfirmation,
      refusal: objection(onSaisonRow ? WORDS.objectionEffect.saisonRow : WORDS.objectionEffect.bewerbung),
    },
    // The labels of the wordings the page draws, so a press after a rewording is refused rather than stamped.
    carry: { token, "text_versions.scope": SEAT_TEXT_VERSIONS.scope, "text_versions.media": SEAT_TEXT_VERSIONS.media },
    children: (
      <ConfirmationFields
        einwilligung={{ name: "whatsapp", wording: SEAT_WORDINGS.scope }}
        media={SEAT_WORDINGS.media}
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

  const view = await runWithIncomingTrace(() => linkViewOf(bewerbungenGetConfirmationView({ token })));
  if (view === null) return LINK_INVALID_PAGE;

  switch (view.state) {
    case "expired":
      return LINK_INVALID_PAGE;
    case "confirmed":
      return alreadyDone(view.answered_at, "confirmed", END.confirmed);
    case "declined":
      return alreadyDone(view.answered_at, "objected", END.objected);
    case "saison_past":
      return closedRow(view, token);
    case "valid":
      return question(view, token, dayOf(view.deadline));
  }
});
