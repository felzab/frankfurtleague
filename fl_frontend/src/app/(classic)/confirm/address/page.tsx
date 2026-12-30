import { cache } from "react";

import { boxRulesOf } from "@/core/action";
import { ADDRESS_CHANGE_WAITING_PERIOD } from "@/core/addressChange";
import { ACCOUNT_COPY } from "@/core/copy/account";
import { COPY } from "@/core/copy/shared";
import { dayOf, formatInstantShort } from "@/core/format";
import { addressChangeGetAddressChangeView } from "@/core/generated/client/sdk";
import { mailedLinkToken } from "@/core/mailedLink";
import { ROUTES } from "@/core/routes";
import { SERVER_COPY } from "@/core/serverCopy";
import { runWithIncomingTrace } from "@/core/traceScope";
import { accountAtNewAddress } from "@/features/address-change/account";
import { readsAsDeadLink } from "@/features/address-change/refusals";
import { linkMissing } from "@/kit/mailedLinkState";
import { mailedMetadata } from "@/kit/mailedMetadata";
import { MailedPage } from "@/kit/MailedPage";
import { TO_ACCOUNT } from "@/kit/StatusCard";

import { answerAddressChange, stopAddressChange } from "./answers";
import { confirmedAgain, confirmedOn, declinedOn, LINK_INVALID_PAGE, stoppedOn } from "./ends";

import type { FLAddressChangeViewEnded, FLAddressChangeViewNew, FLAddressChangeViewPrevious } from "@/core/generated/client/types";
import type { Fact } from "@/kit/Facts";
import type { MailedState } from "@/kit/MailedPage";
import type { Metadata } from "next";

export async function generateMetadata(): Promise<Metadata> {
  return mailedMetadata(ROUTES.addressChangeConfirmation, readState());
}

const WORDS = SERVER_COPY.addressChange;

export default async function AddressChangeConfirmationPage() {
  return <MailedPage {...await readState()} />;
}

const readState = cache(async (): Promise<MailedState> => {
  const token = await mailedLinkToken();
  if (token === null) return linkMissing(TO_ACCOUNT);

  const view = await runWithIncomingTrace(() =>
    addressChangeGetAddressChangeView({ token }).catch((error: unknown) => {
      // A failed read is no state of the link's: it reaches the frame's error boundary.
      if (!readsAsDeadLink(error)) throw error;
      return null;
    }),
  );
  if (view === null) return LINK_INVALID_PAGE;

  if (view.state === "ended") return endedState(view);
  return view.side === "previous" ? stop(view, token) : newState(view, token);
});

function endedState(view: FLAddressChangeViewEnded): MailedState {
  const ended = dayOf(view.ended_on);
  if (view.side === "previous") return view.kind === "stopped" ? stoppedOn(ended) : LINK_INVALID_PAGE;
  // The change takes effect days after the new mailbox's answer, and the page names the answer's day.
  if (view.kind === "effective") return confirmedOn(dayOf(view.confirmed_on) ?? ended);
  return view.kind === "declined" ? declinedOn(ended) : LINK_INVALID_PAGE;
}

async function newState(view: FLAddressChangeViewNew, token: string): Promise<MailedState> {
  if (view.state === "confirmed" && view.effective_from !== null) return confirmedAgain(view.effective_from);
  // The backend cannot see the sign-in store, so its view offers the press an account at the new address closes.
  if (view.state !== "valid" || view.email === null || (await accountAtNewAddress({ token }))) return LINK_INVALID_PAGE;
  const title = COPY.shared.withObject(COPY.shared.emailAddress, "confirm");
  return {
    state: "question",
    title,
    facts: [{ label: COPY.shared.emailAddress, value: { record: view.email, address: true } }],
    sentence: WORDS.new.question,
    sentenceAfter: WORDS.new.waits(ADDRESS_CHANGE_WAITING_PERIOD),
    run: answerAddressChange,
    rules: boxRulesOf(answerAddressChange),
    acts: {
      primary: title,
      // The decline ends the change, so the account keeps the address it has.
      refusal: { verb: "decline", subject: COPY.shared.addressChange.change, consequence: COPY.shared.addressChange.previousStays },
    },
    carry: { token },
  };
}

/** The address on file's link, naming the new address masked, and its day only once the wait runs. */
function stop({ email, effective_from: effectiveFrom }: FLAddressChangeViewPrevious, token: string): MailedState {
  const facts: Fact[] = [{ label: COPY.shared.addressChange.new, value: { record: email, address: true } }];
  if (effectiveFrom !== null) facts.push({ label: COPY.shared.facts.effectiveFrom, value: { record: formatInstantShort(effectiveFrom) } });
  return {
    state: "question",
    title: ACCOUNT_COPY.address.stop,
    facts,
    sentence: WORDS.previous.question,
    run: stopAddressChange,
    rules: boxRulesOf(stopAddressChange),
    acts: { primary: ACCOUNT_COPY.address.stop },
    carry: { token },
  };
}
